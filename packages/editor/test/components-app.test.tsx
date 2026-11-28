/**
 * L07 — os componentes por formulário no APP INTEIRO (happy-dom, fixture SINTÉTICA `logic`), como a pessoa faria
 * (cliques nos controles; o store só para conferir) — PLANO_F6 L07 (a), (f), (g), (h) e as pendências do E14:
 *
 * - Inserir › Jogo › **Componentes ▾** lista os componentes do registro; **Teclado de senha**: Senha "1234" › Ao
 *   acertar: ir para [slide] › OK = 1 entrada; desfazer = documento igual;
 * - **Escolha** com 3 opções e "Disponível se…" (Definir… e só o "3");
 * - **Editar Componente…** (guia contextual/botão direito) com uma PARTE selecionada relê os valores; OK sem mexer = 0
 *   entrada; mudar o texto de uma opção no palco aparece no formulário;
 * - o menu do botão direito: Editar Componente…/Converter em Formas só num componente; **Cor do Texto…** num Rótulo de
 *   Variável (pela Cor da Fonte — 1 entrada);
 * - a janela "Rótulo de Variável" do duplo clique (texto + cor, 1 comando); `controlAt` acha o rótulo de cima;
 * - **Pesquisar comandos**: "senha", "escolha", "salvar o jogo", "game over" acham o componente entre os 3 primeiros.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Action, SceneObject } from '@vnbobo/format';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App.tsx';
import type { EditorEnv } from '../src/app/env.tsx';
import { visibleMenuGroups } from '../src/app/menus/ContextMenu.tsx';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { newComponentCommandId } from '../src/commands-ui/components.commands.ts';
import { componentsExt, openLabelEdit } from '../src/components/form/view.ts';
import { componentDefs } from '../src/components/registry.ts';
import { controlAt, controlDoubleClick } from '../src/components/textfield/edit-label.overlay.tsx';
import { CONTROL_TEXT_STYLE, insertControl } from '../src/doc/commands/actions.ts';
import { partsOf } from '../src/doc/commands/components.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { rawSlide, readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { LOGIC_DIR, logicFiles, logicStore, savedProblems } from './logic-support.ts';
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
  const files: Record<string, string> = { 'project.json': readFileSync(join(LOGIC_DIR, 'project.json'), 'utf8') };
  for (const c of project.chapters)
    for (const s of c.sections) files[s.file] = readFileSync(join(LOGIC_DIR, s.file), 'utf8');
  for (const t of project.tables) files[t.file] = readFileSync(join(LOGIC_DIR, t.file), 'utf8');
  files['scripts/heli.ts'] = readFileSync(join(LOGIC_DIR, 'scripts', 'heli.ts'), 'utf8');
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
const entries = (store: EditorStore): number => store.getState().history.past.length;
const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });

function select(store: EditorStore, slide: string, objects: string[] = []): void {
  act(() => {
    store.getState().select({ slide, slides: [slide], objects });
    store.getState().setView({ focus: objects.length ? 'canvas' : 'slides' });
  });
}

const click = (el: Element): void => act(() => void fireEvent.click(el));

/** Digita num campo controlado do formulário. */
function typeIn(input: HTMLElement, text: string): void {
  act(() => void fireEvent.focus(input));
  act(() => void fireEvent.change(input, { target: { value: text } }));
  act(() => void fireEvent.blur(input));
}

/** Escolhe um slide pelo seletor com miniaturas (botão `label` dentro de `scope`). */
async function pickSlide(scope: HTMLElement, label: string, search: string, slide: string): Promise<void> {
  click(within(scope).getByLabelText(label));
  const picker = await screen.findByTestId('slide-picker');
  act(() => void fireEvent.change(screen.getByLabelText('Procurar slide'), { target: { value: search } }));
  click(await waitFor(() => picker.querySelector(`[data-slide="${slide}"]`) as HTMLElement));
  click(screen.getByTestId('slide-field-ok'));
}

/** Abre a galeria Inserir › Componentes ▾ e escolhe `name`. */
async function fromGallery(store: EditorStore, name: string): Promise<HTMLElement> {
  act(() => store.getState().setView({ ribbonTab: 'insert' }));
  const button = await waitFor(() => document.querySelector('[data-control="insert.component"]') as HTMLElement);
  click(button);
  const item = await screen.findByRole('menuitem', { name: new RegExp(`^${name}`) });
  click(item);
  // o menu fecha e a janela abre (no happy-dom o `aria-hidden` do modal do menu pode ficar na janela — as consultas
  // por papel dentro dela usam `hidden`; no Edge o roteiro e2e acha a janela pelo papel acessível de verdade)
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  return waitFor(() => document.querySelector(`[role="dialog"][aria-label="${name}"]`) as HTMLElement);
}

describe('L07 — componentes no app', () => {
  it('galeria Componentes ▾: os componentes do registro (com a frase); Teclado de senha pelo caminho curto (A.4)', async () => {
    const store = await openApp();
    select(store, 'jogo.s5');
    act(() => store.getState().setView({ ribbonTab: 'insert' }));
    click(await waitFor(() => document.querySelector('[data-control="insert.component"]') as HTMLElement));
    const items = await screen.findAllByRole('menuitem');
    const names = items.map((i) => i.getAttribute('data-component-type'));
    for (const t of ['choice', 'keypad', 'textfield', 'counter', 'savepoint', 'gameover']) expect(names).toContain(t);
    expect(items.find((i) => i.getAttribute('data-component-type') === 'keypad')?.textContent).toMatch(/Cofre, porta/);
    const before = doc(store);
    const n = entries(store);
    click(items.find((i) => i.getAttribute('data-component-type') === 'keypad')!);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    // pela marcação (como `fromGallery`): sob carga, o `aria-hidden` do modal do menu que fechava pode ficar na janela
    // no happy-dom e o `findByRole` não a acha (no Edge o roteiro e2e confere pelo papel acessível de verdade)
    const dialog = await waitFor(
      () => document.querySelector('[role="dialog"][aria-label="Teclado de senha"]') as HTMLElement,
    );
    // o OK desligado até a senha
    expect((within(dialog).getByTestId('component-ok') as HTMLButtonElement).disabled).toBe(true);
    typeIn(within(dialog).getByLabelText('Senha'), '1234');
    await pickSlide(dialog, 'Ao acertar: ir para', 'Fim', 'jogo.s8');
    click(within(dialog).getByTestId('component-ok'));
    await waitFor(() => expect(document.querySelector('[role="dialog"][aria-label="Teclado de senha"]')).toBeNull());
    expect(entries(store)).toBe(n + 1);
    const root = store.getState().selection.objects[0]!;
    const o = readObject(doc(store), 'jogo.s5', root) as unknown as SceneObject;
    expect(o.component).toEqual({ type: 'keypad', version: 1, params: { digits: 4, mode: 'drawn' } });
    const ok = partsOf(readObject(doc(store), 'jogo.s5', root)).get('ok') as unknown as SceneObject;
    expect((ok.on?.click?.[0] as Extract<Action, { do: 'if' }>).then.at(-1)).toEqual({ do: 'goto', slide: 'jogo.s8' });
    expect(savedProblems(doc(store))).toEqual([]);
    act(() => store.getState().undo());
    expect(doc(store)).toEqual(before);
  });

  it('Escolha com 3 opções e "Disponível se…" (A.5); Editar Componente… relê o texto mudado no palco; OK sem mexer = 0', async () => {
    const store = await openApp();
    select(store, 'jogo.s2');
    const dialog = await fromGallery(store, 'Escolha');
    // `hidden`: o happy-dom não devolve o `aria-hidden` que o modal do seletor de slides põe na janela (no Edge o
    // roteiro e2e confere pelo papel acessível de verdade)
    const opt = (n: number): HTMLElement => within(dialog).getByRole('group', { name: `Opção ${n}`, hidden: true });
    typeIn(within(opt(1)).getByLabelText('Texto'), 'Parque');
    await pickSlide(opt(1), 'Ir para', 'Lugar B', 'jogo.s3');
    typeIn(within(opt(2)).getByLabelText('Texto'), 'Casa');
    await pickSlide(opt(2), 'Ir para', 'Reação', 'jogo.s4');
    click(within(dialog).getByRole('button', { name: '+ Opção', hidden: true }));
    typeIn(within(opt(3)).getByLabelText('Texto'), 'Bônus');
    await pickSlide(opt(3), 'Ir para', 'Fim', 'jogo.s8');
    click(within(opt(3)).getAllByRole('button', { name: 'Definir…', hidden: true })[0]!);
    const value = await waitFor(() => within(opt(3)).getByLabelText('Disponível se…: valor'));
    typeIn(value, '3');
    const n = entries(store);
    click(within(dialog).getByTestId('component-ok'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Escolha' })).toBeNull());
    expect(entries(store)).toBe(n + 1);
    const root = store.getState().selection.objects[0]!;
    const parts = [...partsOf(readObject(doc(store), 'jogo.s2', root)).values()] as unknown as SceneObject[];
    expect(parts.map((p) => p.on?.click)).toEqual([
      [{ do: 'goto', slide: 'jogo.s3' }],
      [{ do: 'goto', slide: 'jogo.s4' }],
      [{ do: 'goto', slide: 'jogo.s8' }],
    ]);
    expect(parts[2]!.enabledWhen).toBe('Placar >= 3');
    expect(rawSlide(doc(store), 'jogo.s2')?.choices?.items).toEqual(parts.map((p) => p.id));
    // o texto da opção 2 mudado no palco (o comando do texto da forma)
    const body = structuredClone((parts[1] as Extract<SceneObject, { kind: 'shape' }>).text!);
    body.paragraphs[0]!.runs[0]!.text = 'Dormir';
    act(() => void store.getState().dispatch(setTextBody, { slide: 'jogo.s2', id: parts[1]!.id, text: body }));
    // uma PARTE selecionada (como depois de um clique dentro do grupo): Editar Componente… está no menu
    select(store, 'jogo.s2', [parts[1]!.id]);
    const ids = visibleMenuGroups('object', createRegistry(), envOf(store)).flatMap((g) => g.map((i) => i.command));
    expect(ids).toEqual(expect.arrayContaining(['component.edit', 'component.convert']));
    const reg = createRegistry();
    act(() => void reg.run('component.edit', envOf(store)));
    const again = await screen.findByRole('dialog', { name: 'Editar Componente: Escolha' });
    expect((within(again).getAllByLabelText('Texto')[1] as HTMLInputElement).value).toBe('Dormir');
    const m = entries(store);
    const snapshot = doc(store);
    click(within(again).getByTestId('component-ok'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Editar Componente/ })).toBeNull());
    expect(entries(store)).toBe(m);
    expect(doc(store)).toBe(snapshot);
  });

  it('Editar Componente… › Cor do texto › Ouro › OK muda o texto das opções (1 entrada); as fichas têm rótulo visível', async () => {
    const store = await openApp();
    select(store, 'jogo.s2');
    const dialog = await fromGallery(store, 'Escolha');
    click(within(dialog).getByTestId('component-ok'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Escolha' })).toBeNull());
    const root = store.getState().selection.objects[0]!;
    const parts = () => [...partsOf(readObject(doc(store), 'jogo.s2', root)).values()] as unknown as SceneObject[];
    select(store, 'jogo.s2', [parts()[0]!.id]);
    act(() => void createRegistry().run('component.edit', envOf(store)));
    const again = await screen.findByRole('dialog', { name: 'Editar Componente: Escolha' });
    // a linha "Cores": cada ficha diz o que pinta ("Botões:", "Texto:") e o nome da cor, não o hexadecimal
    const textColor = within(again).getByLabelText(/^Cor do texto:/);
    expect(textColor.textContent).toMatch(/^Texto:\s*Branco$/);
    expect(within(again).getByLabelText(/^Cor dos botões:/).textContent).toMatch(/^Botões:\s*Azul$/);
    click(textColor);
    click(await screen.findByRole('button', { name: 'Ouro' }));
    const n = entries(store);
    click(within(again).getByTestId('component-ok'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Editar Componente/ })).toBeNull());
    expect(entries(store)).toBe(n + 1);
    for (const p of parts())
      expect(p.kind === 'shape' && p.text?.paragraphs[0]?.runs[0]?.color, p.name).toBe('#FFC000');
    expect(savedProblems(doc(store))).toEqual([]);
  });

  it('menu do botão direito: nada de componente numa forma comum; Cor do Texto… num Rótulo de Variável (1 entrada)', async () => {
    const store = logicStore();
    store.getState().select({ slide: 'jogo.s2', slides: ['jogo.s2'], objects: ['jogo.s2/1'] });
    store.getState().setView({ focus: 'canvas' });
    const ids = visibleMenuGroups('object', createRegistry(), envOf(store)).flatMap((g) => g.map((i) => i.command));
    for (const id of ['component.edit', 'component.convert', 'component.textColor']) expect(ids).not.toContain(id);
    store.getState().dispatch(insertControl, {
      slide: 'jogo.s2',
      box: { x: 10, y: 10, w: 160, h: 40 },
      control: { type: 'label', text: '{Placar}', style: { ...CONTROL_TEXT_STYLE } },
    });
    const label = store.getState().selection.objects[0]!;
    store.getState().setView({ focus: 'canvas' });
    const ids2 = visibleMenuGroups('object', createRegistry(), envOf(store)).flatMap((g) => g.map((i) => i.command));
    expect(ids2).toContain('component.textColor');
    expect(ids2).not.toContain('component.edit');
    const n = entries(store);
    render(<App store={store} fetcher={noProjects} />);
    act(() => void createRegistry().run('component.textColor', envOf(store)));
    const dialog = await screen.findByRole('dialog', { name: 'Cor do Texto' });
    click(within(dialog).getByRole('button', { name: 'Vermelho escuro' }));
    expect(entries(store)).toBe(n + 1);
    const o = readObject(doc(store), 'jogo.s2', label) as unknown as SceneObject;
    expect(o.kind === 'control' && o.control.style?.color).toBe('#C00000');
  });

  it('duplo clique num Rótulo de Variável: a janela com o texto e a cor (1 comando); `controlAt` acha o de cima', async () => {
    expect(
      controlAt(
        [
          { id: 'a', kind: 'control', rect: { left: 0, top: 0, right: 100, bottom: 100 } },
          { id: 'b', kind: 'shape', rect: { left: 0, top: 0, right: 100, bottom: 100 } },
          { id: 'c', kind: 'control', rect: { left: 50, top: 50, right: 100, bottom: 100 } },
        ],
        60,
        60,
      ),
    ).toBe('c');
    expect(controlAt([{ id: 'a', kind: 'shape', rect: { left: 0, top: 0, right: 9, bottom: 9 } }], 1, 1)).toBeNull();
    const store = logicStore();
    store.getState().dispatch(insertControl, {
      slide: 'jogo.s2',
      box: { x: 10, y: 10, w: 160, h: 40 },
      control: { type: 'label', text: '{Placar}', style: { ...CONTROL_TEXT_STYLE } },
    });
    const label = store.getState().selection.objects[0]!;
    expect(controlDoubleClick(envOf(store), 'jogo.s2', label)).toEqual({ kind: 'label' });
    expect(controlDoubleClick(envOf(store), 'jogo.s2', 'jogo.s2/1')).toBeNull();
    render(<App store={store} fetcher={noProjects} />);
    act(() => openLabelEdit(store, { slide: 'jogo.s2', id: label }));
    const dialog = await screen.findByRole('dialog', { name: 'Rótulo de Variável' });
    const text = within(dialog).getByLabelText('Texto do rótulo') as HTMLInputElement;
    expect(text.value).toBe('{Placar}');
    typeIn(text, '{Placar} pts');
    click(within(dialog).getByLabelText(/^Cor do texto:/));
    click(await screen.findByRole('button', { name: 'Azul' }));
    const n = entries(store);
    click(within(dialog).getByTestId('label-edit-ok'));
    expect(entries(store)).toBe(n + 1);
    const o = readObject(doc(store), 'jogo.s2', label) as unknown as SceneObject;
    expect(o.kind === 'control' && o.control).toMatchObject({
      type: 'label',
      text: '{Placar} pts',
      style: { color: '#4472C4' },
    });
    expect(componentsExt(store.getState().view).labelEdit).toBeNull();
  });
});

describe('Pesquisar comandos (§1.2): as palavras do usuário acham o componente entre os 3 primeiros', () => {
  const registry = createRegistry();
  const index = buildSearchIndex(registry, createControlRegistry());
  const cases: [string, string][] = [
    ['senha', 'keypad'],
    ['código', 'keypad'],
    ['teclado', 'keypad'],
    ['escolha', 'choice'],
    ['salvar o jogo', 'savepoint'],
    ['lixeira', 'savepoint'],
    ['game over', 'gameover'],
    ['tentar de novo', 'gameover'],
    ['perder', 'gameover'],
    ['placar', 'counter'],
    ['campo de texto', 'textfield'],
  ];
  for (const [q, type] of cases) {
    it(`"${q}" → ${type}`, () => {
      const top = searchEntries(index, q, 3, { developer: false }).map((e) => e.id);
      expect(top, `${q}: ${top.join(', ')}`).toContain(newComponentCommandId(type));
    });
  }
  it('um comando por componente do registro (os da L08 inclusive), com as palavras do componente', () => {
    for (const d of componentDefs()) {
      const c = registry.get(newComponentCommandId(d.type));
      expect(c, d.type).toBeTruthy();
      expect(c?.keywords, d.type).toEqual(expect.arrayContaining(d.keywords as string[]));
    }
  });
});
