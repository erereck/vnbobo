/**
 * E11 — a camada sem código no APP INTEIRO (happy-dom, projeto sintético): os critérios de pronto
 * pela INTERFACE (teclas, cliques na janela Link, no painel Configurações de Ação e no painel
 * Variáveis), conferidos no documento, no `@vnbobo/verify` e no teste de toque do render:
 *
 * - Ctrl+K numa forma → Link → o slide 12 (achado pela busca) → `goto`; Verificar com 0
 *   `flow.inertNav`; com a janela aberta, Ctrl+D/Delete/Ctrl+M NÃO mudam o documento;
 * - Ctrl+D numa fala → 2 setas → Ctrl+K para slides diferentes → `tapAnywhere` desligado (aviso na
 *   barra), sem `flow.tapAnywhereMenu` e sem `flow.inertNav`;
 * - Ctrl+M depois de uma fala → forma → Inserir › Ação → "Hiperlink para: Slide…" → `hitTest({
 *   uiOnly })` acha a forma (render de verdade) e o Verificar dá 0 `flow.inertNav`;
 * - CADA ação do catálogo criada pelo "Adicionar ação…" da lista avançada (com a guia Desenvolvedor)
 *   e um campo de cada uma editado pelo formulário → JSON válido (em 6 partes de 7 ações: uma lista
 *   curta por teste); condição inválida fica vermelha e não grava; reordenar e excluir;
 * - Link de TRECHO de texto (Ctrl+K com o texto em edição) e o `ui` da forma;
 * - Variáveis (criar, renomear com usos, excluir só sem uso), Rótulo de Variável e Área de Toque.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  serializeDocument,
  type Action,
  type ControlObject,
  type Interactions,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { renderSlide } from '@vnbobo/render';
import { verifyProject } from '@vnbobo/verify';
import { produce } from 'immer';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 180_000 });

import { App } from '../src/app/App.tsx';
import { ConditionField } from '../src/actions/ActionList.tsx';
import { ACTION_CATALOG, actionUi } from '../src/actions/catalog.ts';
import { tapAnywhereMenuSlides } from '../src/actions/lint.ts';
import { actionsExt, openControlDialog } from '../src/actions/view.ts';
import { RULE_MESSAGES, setInteractions } from '../src/doc/commands/actions.ts';
import { insertShape } from '../src/doc/commands/insert.ts';
import { newSlide } from '../src/doc/commands/slides.ts';
import { orderedSlideIds, placeOf, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { childrenOf, readObject, viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { customInsertOf } from '../src/insert/tool.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { editSound } from '../src/panes/actions/ActionsPane.tsx';
import { activeTextSession, beginTextEdit } from '../src/text/active.ts';
import { docProblems, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

/**
 * Menus e janelas do Fluent animam ao fechar; desmontar no meio CANCELA a animação: no navegador a
 * promessa `finished` cancelada nasce tratada, no happy-dom não (a mesma conta do `clipboard-app`).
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

/** O sintético (com lista e minigame) como fonte em memória. */
function syntheticSource() {
  const { project, sections } = syntheticProject();
  const p = produce(project, (d) => {
    d.variables.push({ name: 'mochila', type: 'list', initial: [], scope: 'series' });
    d.variables.push({ name: 'nome', type: 'string', initial: '', scope: 'series' });
    d.modules = [{ id: 'battle', entry: 'builtin:battle', title: 'Batalha' }];
  });
  const files: Record<string, string> = { 'project.json': serializeDocument(p) };
  for (const s of sections) {
    const decl = p.chapters.find((c) => c.id === s.chapter)!.sections.find((x) => x.id === s.section)!;
    files[decl.file] = serializeDocument(s);
  }
  return createMemorySource({ key: 'sintetico', label: 'sintético (teste)', files });
}

async function openApp(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: syntheticSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

const key = (k: Partial<KeyboardEventInit> & { key: string }) => act(() => void fireEvent.keyDown(window, k));
const doc = (store: EditorStore): EditorDoc => store.getState().doc!;
const slide = (store: EditorStore, id: string): Slide => viewSlide(doc(store), id) as Slide;
const inertNav = (d: EditorDoc): string[] =>
  verifyProject(d.project, sectionFiles(d))
    .issues.filter((i) => i.code === 'flow.inertNav')
    .map((i) => `${i.slideId} ${i.objectId ?? ''} ${i.message}`);

function selectObject(store: EditorStore, s: string, id: string | null): void {
  act(() => {
    store.getState().select({ slide: s, slides: [s], objects: id ? [id] : [] });
    store.getState().setView({ focus: 'canvas' });
  });
}

function selectSlide(store: EditorStore, s: string): void {
  act(() => {
    store.getState().select({ slide: s, slides: [s], objects: [] });
    store.getState().setView({ focus: 'slides' });
  });
}

/** Insere uma forma (a Inserir › Formas do E08 — o comando) e devolve o ID. */
function addShape(store: EditorStore, s: string, x: number, y: number): string {
  act(() => {
    store.getState().dispatch(insertShape, {
      slide: s,
      geometry: { preset: 'rightArrow' },
      box: { x, y, w: 90, h: 50 },
      baseName: 'Seta',
    });
  });
  return store.getState().selection.objects[0] as string;
}

/** Na janela Link: busca o slide (texto ou número) e confirma. */
async function pickInLink(query: string, slideId: string): Promise<void> {
  const dialog = await screen.findByTestId('link-dialog');
  const search = within(dialog).getByLabelText('Procurar slide');
  act(() => void fireEvent.change(search, { target: { value: query } }));
  const row = await waitFor(() => {
    const r = dialog.querySelector(`[data-slide="${slideId}"]`);
    expect(r).not.toBeNull();
    return r as HTMLElement;
  });
  act(() => void fireEvent.click(row));
  act(() => void fireEvent.click(within(dialog).getByTestId('link-ok')));
  await waitFor(() => expect(screen.queryByTestId('link-dialog')).toBeNull());
}

describe('Link (Ctrl+K)', () => {
  it('Ctrl+K numa forma → o slide 12 pela busca → goto; janela aberta segura Ctrl+D/Delete/Ctrl+M; Verificar limpo', async () => {
    const store = await openApp();
    // o capítulo A tem 10 slides: mais 2 depois do último = o slide 12
    selectSlide(store, 'a.s10');
    act(() => void store.getState().dispatch(newSlide, { after: 'a.s10' }));
    act(() => void store.getState().dispatch(newSlide, {}));
    const twelve = orderedSlideIds(doc(store).project).find((id) => placeOf(doc(store).project, id)?.number === 12)!;
    expect(twelve).toBeTruthy();
    const target = 'a.s4';
    const id = addShape(store, target, 100, 100);
    selectObject(store, target, id);
    await key({ key: 'k', ctrlKey: true });
    const dialog = await screen.findByTestId('link-dialog');
    expect(store.getState().view.modals.length).toBeGreaterThan(0);
    // documento protegido por trás da janela
    const before = store.getState().doc;
    await key({ key: 'd', ctrlKey: true });
    await key({ key: 'Delete' });
    await key({ key: 'm', ctrlKey: true });
    expect(store.getState().doc).toBe(before);
    // "Próximo/Anterior" aparecem no topo, como no "Colocar neste Documento"
    expect(within(dialog).getByText('Próximo slide')).toBeTruthy();
    expect(within(dialog).getByText('Slide anterior')).toBeTruthy();
    await pickInLink('12', twelve);
    const o = readObject(doc(store), target, id)!;
    expect(o.on?.click).toEqual([{ do: 'goto', slide: twelve }]);
    expect(store.getState().history.past.at(-1)?.label).toBe('Link');
    expect(inertNav(doc(store))).toEqual([]);
    expect(docProblems(doc(store))).toEqual([]);
    // Editar Link: a janela abre com o destino atual e "Remover Link" tira
    selectObject(store, target, id);
    await key({ key: 'k', ctrlKey: true });
    const again = await screen.findByTestId('link-dialog');
    expect(within(again).getByText('Editar Link')).toBeTruthy();
    act(() => void fireEvent.click(within(again).getByTestId('link-remove')));
    await waitFor(() => expect(screen.queryByTestId('link-dialog')).toBeNull());
    expect(readObject(doc(store), target, id)!.on).toBeUndefined();
  });

  it('Ctrl+D numa fala → 2 setas → Ctrl+K para slides diferentes → vira MENU (aviso), sem flow.tapAnywhereMenu', async () => {
    const store = await openApp();
    selectSlide(store, 'a.s7');
    await key({ key: 'd', ctrlKey: true });
    const copy = store.getState().selection.slide!;
    expect(copy).not.toBe('a.s7');
    expect(slide(store, copy).advance.tapAnywhere).toBe(true);
    const left = addShape(store, copy, 80, 200);
    const right = addShape(store, copy, 780, 200);
    // a cópia da fala traz o ▶ (`next`): a 1ª seta para OUTRO destino já é o 2º objeto com
    // navegação para um destino diferente — o slide vira menu nesse Ctrl+K (regra 6)
    selectObject(store, copy, left);
    await key({ key: 'k', ctrlKey: true });
    await pickInLink('Hub', 'a.s5');
    expect(slide(store, copy).advance.tapAnywhere).toBeUndefined();
    expect(readObject(doc(store), copy, left)?.ui).toBe(true);
    expect(store.getState().messages.at(-1)?.text).toContain(RULE_MESSAGES.menu);
    selectObject(store, copy, right);
    await key({ key: 'k', ctrlKey: true });
    await pickInLink('Vitrine', 'a.s1');
    expect(readObject(doc(store), copy, right)?.on?.click).toEqual([{ do: 'goto', slide: 'a.s1' }]);
    expect(slide(store, copy).advance.tapAnywhere).toBeUndefined();
    expect(tapAnywhereMenuSlides(doc(store))).toEqual([]);
    expect(inertNav(doc(store))).toEqual([]);
    // Ctrl+Z: cada Ctrl+K é UMA entrada — o 1º desfaz o link E o "virou menu" juntos
    act(() => void store.getState().undo());
    expect(readObject(doc(store), copy, right)?.on).toBeUndefined();
    expect(slide(store, copy).advance.tapAnywhere).toBeUndefined();
    act(() => void store.getState().undo());
    expect(slide(store, copy).advance.tapAnywhere).toBe(true);
    expect(readObject(doc(store), copy, left)?.on).toBeUndefined();
  });
});

/** A forma de cima da vitrine (com o áudio — mídia — e objetos no slide) recebe a lista. */
const LIST_SLIDE = 'a.s1';
const LIST_OBJECT = 'a.s1/30';
const ALL_KINDS = Object.keys(ACTION_CATALOG) as Action['do'][];
/** O catálogo em partes de 7 (6 testes). */
const CATALOG_PARTS: Action['do'][][] = Array.from({ length: Math.ceil(ALL_KINDS.length / 7) }, (_, i) =>
  ALL_KINDS.slice(i * 7, i * 7 + 7),
);

const listOf = (store: EditorStore): Action[] =>
  (readObject(doc(store), LIST_SLIDE, LIST_OBJECT)?.on as Interactions | undefined)?.click ?? [];

/** O app com a guia Desenvolvedor, a forma da vitrine selecionada e a "Mais ações (lista)". */
async function openAdvancedList(): Promise<{ store: EditorStore; pane: HTMLElement }> {
  const store = await openApp();
  act(() => store.getState().setView({ developer: true }));
  selectObject(store, LIST_SLIDE, LIST_OBJECT);
  act(() => store.getState().setView({ taskPane: 'actions' }));
  const pane = await screen.findByTestId('actions-pane');
  act(() => void fireEvent.click(within(pane).getByLabelText('Mais ações (lista)')));
  return { store, pane };
}

describe('Configurações de Ação', () => {
  it('Ctrl+M depois de uma fala → forma → Ação › Hiperlink para: Slide… → hitTest({ uiOnly }) acha a forma', async () => {
    const store = await openApp();
    selectSlide(store, 'a.s7');
    await key({ key: 'm', ctrlKey: true });
    const s = store.getState().selection.slide!;
    expect(slide(store, s).advance.tapAnywhere).toBe(true);
    const id = addShape(store, s, 300, 200);
    selectObject(store, s, id);
    act(() => store.getState().setView({ ribbonTab: 'insert' }));
    const button = await waitFor(() => {
      const b = document.querySelector('[data-command="insert.action"]');
      expect(b).not.toBeNull();
      return b as HTMLElement;
    });
    act(() => void fireEvent.click(button));
    const pane = await screen.findByTestId('actions-pane');
    act(() => void fireEvent.click(within(pane).getByLabelText('Hiperlink para:')));
    expect(readObject(doc(store), s, id)?.on?.click).toEqual([{ do: 'next' }]);
    expect(readObject(doc(store), s, id)?.ui).toBe(true); // regra do `ui`, no mesmo comando
    // "Slide…" e o seletor
    const link = within(pane).getByLabelText('Hiperlink para');
    act(() => void fireEvent.click(link));
    const option = await screen.findByRole('option', { name: 'Slide…' });
    act(() => void fireEvent.click(option));
    const field = await waitFor(() => within(pane).getByLabelText('Slide de destino'));
    act(() => void fireEvent.click(field));
    const picker = await screen.findByTestId('slide-picker');
    const search = screen.getByLabelText('Procurar slide');
    act(() => void fireEvent.change(search, { target: { value: 'Hub' } }));
    const row = await waitFor(() => {
      const r = picker.querySelector('[data-slide="a.s5"]');
      expect(r).not.toBeNull();
      return r as HTMLElement;
    });
    act(() => void fireEvent.click(row));
    act(() => void fireEvent.click(screen.getByTestId('slide-field-ok')));
    expect(readObject(doc(store), s, id)?.on?.click).toEqual([{ do: 'goto', slide: 'a.s5' }]);
    expect(inertNav(doc(store))).toEqual([]);
    // o teste de toque do RENDER (o mesmo do player) num slide de fala acha a forma
    const container = document.createElement('div');
    document.body.append(container);
    const view = renderSlide(container, slide(store, s), {
      project: doc(store).project,
      assets: { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' },
      mode: 'player',
    });
    const hit = view.hitTest(345, 225, { uiOnly: true });
    expect(hit?.target.object.id).toBe(id);
    // fora da forma: "qualquer lugar" (null)
    expect(view.hitTest(800, 500, { uiOnly: true })).toBeNull();
    view.dispose();
    container.remove();
  });

  it('Jogo › Ao Entrar/Sair do Slide: ligar "Ao tocar em qualquer lugar" com um botão pergunta (regra 2); Sim = `ui` no mesmo comando; "Após"', async () => {
    const store = await openApp();
    // b.s1: quiosque com uma forma que tem clique e NÃO recebe o toque
    selectSlide(store, 'b.s1');
    act(() => store.getState().setView({ ribbonTab: 'game' }));
    const button = await waitFor(() => document.querySelector('[data-command="game.slideEvents"]') as HTMLElement);
    act(() => void fireEvent.click(button));
    const pane = await screen.findByTestId('actions-pane');
    const tap = pane.querySelector('input[data-field="slide.tapAnywhere"]') as HTMLInputElement;
    const before = store.getState().doc;
    act(() => void fireEvent.click(tap));
    // a pergunta antes de gravar: nada mudou ainda
    const ask = await screen.findByTestId('tap-anywhere-ask');
    expect(ask.textContent).toMatch(/Este slide tem um objeto com clique\. Ele continua recebendo o toque\?/);
    expect(store.getState().doc).toBe(before);
    const entries = store.getState().history.past.length;
    act(() => void fireEvent.click(within(ask).getByRole('button', { name: /Sim/ })));
    expect(slide(store, 'b.s1').advance.tapAnywhere).toBe(true);
    expect(readObject(doc(store), 'b.s1', 'b.s1/2')?.ui).toBe(true);
    expect(store.getState().history.past.length).toBe(entries + 1); // um desfazer só
    expect(inertNav(doc(store))).toEqual([]);
    // "Avançar após 2 s para: Próximo slide" (QTE — o controle da L06 grava o `afterMs` de sempre)
    const after = pane.querySelector('input[data-field="slide.advanceAfter.ms"]') as HTMLInputElement;
    act(() => void fireEvent.change(after, { target: { value: '2' } }));
    act(() => void fireEvent.blur(after));
    expect(slide(store, 'b.s1').advance.afterMs).toBe(2000);
    // Ctrl+Z (pelo store) desfaz o "Após" e depois o toque com o `ui` juntos
    act(() => void store.getState().undo());
    act(() => void store.getState().undo());
    expect(slide(store, 'b.s1').advance.tapAnywhere).toBeUndefined();
    expect(readObject(doc(store), 'b.s1', 'b.s1/2')?.ui).toBeUndefined();
  });

  it('o catálogo inteiro passa pela interface, em partes (toda ação do formato numa parte)', () => {
    expect(CATALOG_PARTS.flat()).toEqual(ALL_KINDS);
    expect(ALL_KINDS).toHaveLength(42);
  });

  // Uma lista CURTA por teste: a lista cresce a cada ação e cada mudança redesenha as linhas do Fluent —
  // as 42 numa lista só custavam ~65 s sozinhas e passavam dos 180 s com o portão inteiro em paralelo.
  for (const [part, kinds] of CATALOG_PARTS.entries()) {
    it(`catálogo ${part + 1}/${CATALOG_PARTS.length} (${kinds.join(', ')}): "Adicionar ação…" e um campo de cada pelo formulário → JSON válido`, async () => {
      const { store, pane } = await openAdvancedList();
      for (const kind of kinds) {
        const add = await waitFor(() => {
          const el = pane.querySelector('[data-add-action="click"]');
          expect(el).not.toBeNull();
          return el as HTMLElement;
        });
        act(() => void fireEvent.click(add));
        const option = await screen.findByRole('option', { name: actionUi(kind).label });
        act(() => void fireEvent.click(option));
        const list = listOf(store);
        expect({ kind, last: list.at(-1)?.do }).toEqual({ kind, last: kind });
        // a ação nova nasce com o formulário aberto: fecha (formulários abertos pesariam)
        const fresh = pane.querySelector(`[data-action-phrase="click.${list.length - 1}"]`) as HTMLElement;
        expect(fresh.getAttribute('aria-expanded')).toBe('true');
        act(() => void fireEvent.click(fresh));
      }
      expect(listOf(store)).toHaveLength(1 + kinds.length); // a ação que já existia + uma de cada
      expect(docProblems(doc(store))).toEqual([]);
      // as frases aparecem nas linhas
      expect(pane.querySelector('[data-action-phrase="click.0"]')?.textContent).toBe('Ir para: Hub (slide 5)');
      // o 1º campo de CADA ação, pelo controle dele (texto, número, lista suspensa, slide, caixa,
      // sublista, resultado): o formulário grava (validando antes) e a ação continua válida
      const edited: string[] = [];
      const current = (i: number) => listOf(store)[i] as unknown as Record<string, unknown>;
      for (let i = 1; i <= kinds.length; i++) {
        const a = current(i) as unknown as Action;
        const ui = actionUi(a.do);
        // o 1º campo — ou um que tenha OUTRA escolha no projeto sintético (uma só mídia, uma só lista,
        // um só minigame; o som sem arquivo exige "parar outros")
        const prefer = FIRST_EDITABLE[a.do];
        const f = ui.fields.find((x) => (prefer ? x.key === prefer : x.key !== 'cond'));
        if (!f) continue;
        const phrase = pane.querySelector(`[data-action-phrase="click.${i}"]`) as HTMLElement;
        act(() => void fireEvent.click(phrase));
        const before = JSON.stringify(current(i)[f.key]);
        await editField(pane, `click.${i}.${f.key}`, f.kind, f.key);
        const after = current(i)[f.key];
        expect({ kind: a.do, key: f.key, changed: JSON.stringify(after) !== before }).toEqual({
          kind: a.do,
          key: f.key,
          changed: true,
        });
        if (SAMPLE_PARSED[f.kind]) expect(after).toEqual(SAMPLE_PARSED[f.kind]!(SAMPLE_TEXT[f.kind]!(f.key), f.key));
        edited.push(`${a.do}.${f.key}`);
        act(() => void fireEvent.click(phrase)); // fecha
      }
      // toda ação com campo foi editada pela interface (só as sem campo — próximo, anterior… — ficam fora)
      expect(edited).toHaveLength(kinds.filter((k) => actionUi(k).fields.length).length);
      expect(docProblems(doc(store))).toEqual([]);
    });
  }

  it('"Quando…" inválido fica vermelho e não grava; reordenar e excluir', async () => {
    const { store, pane } = await openAdvancedList();
    const add = await waitFor(() => pane.querySelector('[data-add-action="click"]') as HTMLElement);
    act(() => void fireEvent.click(add));
    const waitOption = await screen.findByRole('option', { name: actionUi('wait').label });
    act(() => void fireEvent.click(waitOption));
    expect(listOf(store).map((a) => a.do)).toEqual(['goto', 'wait']);
    act(() => void fireEvent.click(pane.querySelector('[data-action-phrase="click.1"]') as HTMLElement)); // fecha
    // expressão inválida: vermelha, NÃO grava
    const firstPhrase = pane.querySelector('[data-action-phrase="click.0"]') as HTMLElement;
    act(() => void fireEvent.click(firstPhrase));
    const mode = within(pane).getAllByLabelText('Quando: tipo')[0]!;
    act(() => void fireEvent.click(mode));
    const exprOption = await screen.findByRole('option', { name: 'Expressão…' });
    act(() => void fireEvent.click(exprOption));
    expect(listOf(store)[0]!.when).toBe('true');
    const expr = await waitFor(() => within(pane).getAllByLabelText('Quando: expressão')[0] as HTMLInputElement);
    const before = store.getState().doc;
    act(() => void fireEvent.change(expr, { target: { value: 'placar >= ' } }));
    act(() => void fireEvent.blur(expr));
    expect(store.getState().doc).toBe(before);
    expect(pane.querySelector('[data-field-error="click.0.when.expr"]')?.textContent).toMatch(/inválida/);
    act(() => void fireEvent.change(expr, { target: { value: 'money >= 3' } }));
    act(() => void fireEvent.blur(expr));
    expect(listOf(store)[0]!.when).toBe('money >= 3');
    // reordenar (↓) e excluir: uma entrada cada
    const entries = store.getState().history.past.length;
    const row0 = pane.querySelector('[data-action-row="click.0"]') as HTMLElement;
    act(() => void fireEvent.click(within(row0).getByRole('button', { name: 'Mover para baixo' })));
    expect(listOf(store).map((a) => a.do)).toEqual(['wait', 'goto']);
    const row1 = pane.querySelector('[data-action-row="click.1"]') as HTMLElement;
    act(() => void fireEvent.click(within(row1).getByRole('button', { name: 'Excluir ação' })));
    expect(listOf(store).map((a) => a.do)).toEqual(['wait']);
    expect(store.getState().history.past.length).toBe(entries + 2);
    expect(docProblems(doc(store))).toEqual([]);
  });
});

/** Campo editado por ação quando o 1º não tem outra escolha no projeto sintético. */
const FIRST_EDITABLE: Partial<Record<Action['do'], string>> = {
  media: 'op',
  sound: 'stopAll',
  giveItem: 'item',
  removeItem: 'item',
  runScript: 'fn',
  startModule: 'params',
};

/** Edita um campo pelo CONTROLE dele (como a pessoa faria) e espera o comando. */
async function editField(pane: HTMLElement, key: string, kind: string, field: string): Promise<void> {
  const q = (sel: string) => pane.querySelector(sel) as HTMLElement | null;
  const typed = SAMPLE_TEXT[kind];
  if (typed) {
    const input = await waitFor(() => {
      const el = q(`input[data-field="${key}"], textarea[data-field="${key}"]`);
      expect(el).not.toBeNull();
      return el as HTMLInputElement;
    });
    act(() => void fireEvent.change(input, { target: { value: typed(field) } }));
    act(() => void fireEvent.blur(input));
    return;
  }
  if (kind === 'boolean') {
    const box = await waitFor(() => q(`input[data-field="${key}"]`) as HTMLInputElement);
    act(() => void fireEvent.click(box));
    return;
  }
  if (kind === 'slide' || kind === 'slides') {
    const button = await waitFor(
      () => q(`button[data-field="${kind === 'slides' ? `${key}.add` : key}"]`) as HTMLElement,
    );
    act(() => void fireEvent.click(button));
    const picker = await screen.findByTestId('slide-picker');
    const search = screen.getByLabelText('Procurar slide');
    act(() => void fireEvent.change(search, { target: { value: 'Hub' } }));
    const row = await waitFor(() => picker.querySelector('[data-slide="a.s5"]') as HTMLElement);
    act(() => void fireEvent.click(row));
    act(() => void fireEvent.click(screen.getByTestId('slide-field-ok')));
    return;
  }
  if (kind === 'actions') {
    const add = await waitFor(() => q(`[data-add-action="${key}"]`) as HTMLElement);
    act(() => void fireEvent.click(add));
    const option = await screen.findByRole('option', { name: 'Próximo slide' });
    act(() => void fireEvent.click(option));
    return;
  }
  if (kind === 'item') {
    // o SELETOR DE ITENS (L06): "Novo item…" e o nome, sem aspas
    const combo = await waitFor(() => q(`[data-field="${key}"] [role="combobox"]`) as HTMLElement);
    act(() => void fireEvent.click(combo));
    const novo = await screen.findByRole('option', { name: 'Novo item…' });
    act(() => void fireEvent.click(novo));
    const input = await waitFor(() => q(`input[data-field="${key}.new"]`) as HTMLInputElement);
    act(() => void fireEvent.change(input, { target: { value: 'Queijo' } }));
    act(() => void fireEvent.keyDown(input, { key: 'Enter' }));
    return;
  }
  if (kind === 'outcomes') {
    const input = await waitFor(() => q(`input[data-field="${key}.new"]`) as HTMLInputElement);
    act(() => void fireEvent.change(input, { target: { value: 'fugiu' } }));
    act(() => void fireEvent.keyDown(input, { key: 'Enter' }));
    return;
  }
  // listas suspensas (enum, variável, faixa, arquivo, capítulo, minigame, slot, objeto(s), mídia)
  const combo = await waitFor(() => {
    const el = q(`[data-field="${key}"]`);
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  act(() => void fireEvent.click(combo));
  // a lista do Fluent (no portal): a que a caixa controla
  const listbox = await waitFor(() => {
    const id = combo.getAttribute('aria-controls');
    const el = (id ? document.getElementById(id) : null) ?? document.querySelector('.fui-Listbox');
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  // um valor (`option`) ou vários (`menuitemcheckbox`, com `aria-checked`)
  const options = [...listbox.querySelectorAll<HTMLElement>('[role="option"], [role="menuitemcheckbox"]')];
  const pick = options.find(
    (o) =>
      o.getAttribute('aria-selected') !== 'true' &&
      o.getAttribute('aria-checked') !== 'true' &&
      o.getAttribute('aria-disabled') !== 'true',
  );
  expect(pick).toBeTruthy();
  act(() => void fireEvent.click(pick!));
  // a lista de vários valores fica aberta: fechar clicando na caixa de novo (Esc subiria ao palco)
  if (kind === 'objects') act(() => void fireEvent.click(combo));
}

const SAMPLE_TEXT: Partial<Record<string, (key: string) => string>> = {
  expr: (k) => (k === 'item' ? '"Queijo"' : k === 'assetExpr' ? '"img"' : 'money + 2'),
  template: () => 'Você tem {money}.',
  text: (k) => (k === 'fn' ? 'abrir' : 'Texto editado'),
  macroFn: () => 'abrir',
  url: () => 'https://exemplo.org',
  int: () => '4',
  number: () => '2,5',
  ms: () => '1,5',
  fraction: () => '40',
  weights: () => '3',
  json: () => '{ "nivel": 2 }',
  jsonArray: () => '[1, "dois"]',
};
const SAMPLE_PARSED: Partial<Record<string, (v: string, key: string) => unknown>> = {
  expr: (v) => v,
  template: (v) => v,
  text: (v) => v,
  macroFn: (v) => v,
  url: (v) => v,
  int: () => 4,
  number: () => 2.5,
  ms: () => 1500,
  fraction: () => 0.4,
  weights: () => [3],
  json: () => ({ nivel: 2 }),
  jsonArray: () => [1, 'dois'],
};

describe('link de trecho, variáveis, Inserir › Jogo', () => {
  it('Ctrl+K com TEXTO selecionado na edição: link do trecho + `ui` da forma; com o ▶ o slide de fala vira MENU (regra 6)', async () => {
    const store = await openApp();
    const s = 'a.s7'; // fala "Ao tocar em qualquer lugar" com o ▶ (`next`) — o 2º destino vem do TRECHO
    const original = doc(store);
    selectObject(store, s, 'a.s7/2');
    act(() => beginTextEdit(store, 'a.s7/2', { mode: 'all' }));
    await waitFor(() => expect(activeTextSession(store)).not.toBeNull());
    const editor = document.querySelector('.nv-text-editor') as HTMLElement;
    act(() => void fireEvent.keyDown(editor, { key: 'k', ctrlKey: true }));
    const dialog = await screen.findByTestId('link-dialog');
    expect(within(dialog).getByText(/ao tocar\/clicar no texto selecionado/)).toBeTruthy();
    await pickInLink('Hub', 'a.s5');
    const o = readObject(doc(store), s, 'a.s7/2') as unknown as ShapeObject;
    expect(o.ui).toBe(true);
    expect(o.text!.paragraphs[0]!.runs.some((r) => r.link?.click?.[0]?.do === 'goto')).toBe(true);
    expect(slide(store, s).advance.tapAnywhere).toBeUndefined();
    expect(store.getState().messages.at(-1)?.text).toContain(RULE_MESSAGES.menu);
    expect(tapAnywhereMenuSlides(doc(store))).toEqual([]);
    expect(inertNav(doc(store))).toEqual([]);
    // Ctrl+Z: UMA entrada desfaz o link do trecho E as regras juntos (pedido E11 (2), feito na V03 — antes eram duas:
    // 1º o link, 2º as regras)
    act(() => void store.getState().undo());
    const undone = readObject(doc(store), s, 'a.s7/2') as unknown as ShapeObject;
    expect(undone.text!.paragraphs[0]!.runs.some((r) => r.link)).toBe(false);
    expect(inertNav(doc(store))).toEqual([]);
    expect(slide(store, s)).toEqual(viewSlide(original, s));
  });

  it('janelas Link e Rótulo de Variável: o 1º Esc fecha mesmo quando outro ouvinte (a dica da faixa) já o consumiu', async () => {
    const store = await openApp();
    selectObject(store, 'a.s2', 'a.s2/2');
    key({ key: 'k', ctrlKey: true });
    const dialog = await screen.findByTestId('link-dialog');
    // a dica (Tooltip do Fluent) aberta atrás da janela faz `preventDefault` no Esc na captura
    const tooltip = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') e.preventDefault();
    };
    document.addEventListener('keydown', tooltip, { capture: true });
    try {
      const search = within(dialog).getByLabelText('Procurar slide');
      act(() => void fireEvent.keyDown(search, { key: 'Escape' }));
      await waitFor(() => expect(screen.queryByTestId('link-dialog')).toBeNull());
      expect(actionsExt(store.getState().view).link).toBeNull();
      // a janela do Rótulo de Variável (aberta pela faixa — a dica do PRÓPRIO botão fica aberta) também
      act(() => openControlDialog(store, { kind: 'label' }));
      const text = await screen.findByLabelText('Texto do rótulo');
      // com a lista suspensa ABERTA dentro da janela, o Esc é dela: a janela fica
      const variable = (text.closest('[role="dialog"]') as HTMLElement).querySelector(
        '[role="combobox"]',
      ) as HTMLElement;
      act(() => void fireEvent.click(variable));
      await waitFor(() => expect(variable.getAttribute('aria-expanded')).toBe('true'));
      act(() => void fireEvent.keyDown(variable, { key: 'Escape' }));
      expect(actionsExt(store.getState().view).control).not.toBeNull();
      act(() => void fireEvent.keyDown(text, { key: 'Escape' }));
      await waitFor(() => expect(actionsExt(store.getState().view).control).toBeNull());
    } finally {
      document.removeEventListener('keydown', tooltip, { capture: true });
    }
  });

  it('janela Link com navegação CONDICIONAL na lista: avisa e o Link não a apaga', async () => {
    const store = await openApp();
    const rich: Action = { do: 'goto', slide: 'a.s4', when: 'money > 3' };
    act(() => {
      store.getState().dispatch(setInteractions, { slide: 'a.s2', id: 'a.s2/2', click: [rich] });
    });
    selectObject(store, 'a.s2', 'a.s2/2');
    key({ key: 'k', ctrlKey: true });
    const dialog = await screen.findByTestId('link-dialog');
    expect(within(dialog).getByTestId('link-other-nav').textContent).toMatch(/navegação com condição/);
    await pickInLink('Hub', 'a.s5');
    const click = (readObject(doc(store), 'a.s2', 'a.s2/2')?.on as Interactions).click;
    expect(click).toEqual([{ do: 'goto', slide: 'a.s5' }, rich]);
  });

  it('"Tocar som:" troca só o som e o "Parar outros sons" (o volume fica)', () => {
    const snd: Action = { do: 'sound', asset: 'a1', volume: 0.5 };
    expect(editSound([snd], { asset: 'a2' })).toEqual([{ do: 'sound', asset: 'a2', volume: 0.5 }]);
    expect(editSound([snd], { stopAll: true })).toEqual([{ ...snd, stopAll: true }]);
    expect(editSound([{ ...snd, stopAll: true }], { stopAll: false })).toEqual([snd]);
    // sem som, a ação só para os outros
    expect(editSound([snd], { asset: null })).toEqual([{ do: 'sound', volume: 0.5, stopAll: true }]);
    // a lista que mudou por fora volta igual
    expect(editSound([{ do: 'next' }], { asset: 'a2' })).toEqual([{ do: 'next' }]);
  });

  it('"Quando…": "Tem o item…" sem variável Lista aparece desligada (com o motivo) e não grava', async () => {
    const onChange = vi.fn();
    render(
      <ConditionField
        doc={syntheticDoc()}
        slide="a.s1"
        label="Quando"
        fieldKey="t.when"
        value={undefined}
        optional
        onChange={onChange}
      />,
    );
    act(() => void fireEvent.click(screen.getByLabelText('Quando: tipo')));
    const has = await screen.findByRole('option', { name: /Tem o item… \(crie antes uma variável Lista\)/ });
    expect(has.getAttribute('aria-disabled')).toBe('true');
    act(() => void fireEvent.click(has));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Variáveis: criar, renomear (usos acompanham), excluir só sem uso', async () => {
    const store = await openApp();
    selectSlide(store, 'a.s1');
    act(() => store.getState().setView({ taskPane: 'variables' }));
    const pane = await screen.findByTestId('variables-pane');
    const name = within(pane).getByLabelText('Nome da nova variável');
    act(() => void fireEvent.change(name, { target: { value: 'Placar' } }));
    act(() => void fireEvent.click(within(pane).getByTestId('new-variable-add')));
    expect(doc(store).project.variables.find((v) => v.name === 'Placar')).toEqual({
      name: 'Placar',
      type: 'number',
      initial: 0,
      scope: 'series',
    });
    // nome repetido: vermelho e o botão desliga
    act(() => void fireEvent.change(name, { target: { value: 'money' } }));
    expect(within(pane).getByText('Já existe a variável "money".')).toBeTruthy();
    // renomear money → dinheiro: o rótulo {money} C e o Ao Entrar acompanham
    const field = pane.querySelector('input[data-field="variable.money.name"]') as HTMLInputElement;
    act(() => void fireEvent.change(field, { target: { value: 'dinheiro' } }));
    act(() => void fireEvent.blur(field));
    expect(doc(store).project.variables[0]).toMatchObject({ name: 'dinheiro', aliases: ['money'] });
    const label = readObject(doc(store), 'a.s1', 'a.s1/15') as unknown as ControlObject;
    expect(label.control).toMatchObject({ text: '{dinheiro} C' });
    expect(slide(store, 'a.s1').onEnter).toEqual([{ do: 'setVar', name: 'dinheiro', op: 'add', value: '1' }]);
    // excluir a usada é recusado (aviso) e a lista de usos aparece
    const del = await waitFor(() => pane.querySelector('[data-variable-delete="dinheiro"]') as HTMLElement);
    act(() => void fireEvent.click(del));
    expect(doc(store).project.variables.some((v) => v.name === 'dinheiro')).toBe(true);
    expect(store.getState().messages.at(-1)?.text).toMatch(/é usada em 2 lugares/);
    expect(within(pane).getByTestId('variable-uses-dinheiro').textContent).toMatch(/Slide 1/);
    act(() => void fireEvent.click(pane.querySelector('[data-variable-delete="Placar"]') as HTMLElement));
    expect(doc(store).project.variables.some((v) => v.name === 'Placar')).toBe(false);
  });

  it('Inserir › Rótulo de Variável (escolhe a variável) e Área de Toque (contorno tracejado no palco)', async () => {
    const store = await openApp();
    const s = 'a.s2';
    selectSlide(store, s);
    act(() => store.getState().setView({ ribbonTab: 'insert', focus: 'canvas' }));
    const labelButton = await waitFor(
      () => document.querySelector('[data-command="insert.variableLabel"]') as HTMLElement,
    );
    act(() => void fireEvent.click(labelButton));
    const ok = await screen.findByTestId('control-ok');
    // erro de digitação no modelo: vermelho e o Inserir desliga (o placar quebrado não chega ao jogo)
    const textField = screen.getByLabelText('Texto do rótulo') as HTMLInputElement;
    act(() => void fireEvent.change(textField, { target: { value: 'Moedas: {monye}' } }));
    expect(screen.getByText(/Variável não declarada: monye/)).toBeTruthy();
    expect((ok as HTMLButtonElement).disabled).toBe(true);
    act(() => void fireEvent.change(textField, { target: { value: '{money}' } }));
    expect(screen.queryByText(/Variável não declarada/)).toBeNull();
    expect((ok as HTMLButtonElement).disabled).toBe(false);
    act(() => void fireEvent.click(ok));
    await waitFor(() => expect(actionsExt(store.getState().view).control).toBeNull());
    expect(store.getState().view.tool).toBe('insert');
    const env = { store, source: null, assets: null };
    act(() => customInsertOf(store)!.create(env, { x: 20, y: 20, w: 160, h: 36 }));
    const created = childrenOf(doc(store), s, null).at(-1) as unknown as ControlObject;
    expect(created).toMatchObject({ kind: 'control', name: 'Rótulo de Variável 2' });
    expect(created.control).toMatchObject({ type: 'label', text: '{money}' });
    expect(store.getState().view.taskPane).toBe('actions');
    // Área de Toque
    const hotspotButton = document.querySelector('[data-command="insert.hotspot"]') as HTMLElement;
    act(() => void fireEvent.click(hotspotButton));
    act(() => customInsertOf(store)!.create(env, { x: 300, y: 100, w: 120, h: 80 }));
    const hot = childrenOf(doc(store), s, null).at(-1)!;
    expect(hot).toMatchObject({ kind: 'hotspot', name: 'Área de Toque 3', w: 120, h: 80 });
    await waitFor(() => expect(document.querySelector(`[data-hotspot="${hot.id}"]`)).not.toBeNull());
    expect(document.querySelector(`[data-hotspot="${hot.id}"]`)?.getAttribute('stroke-dasharray')).toBe('6 4');
    expect(docProblems(doc(store))).toEqual([]);
  });
});
