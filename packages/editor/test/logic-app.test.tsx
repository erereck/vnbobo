/**
 * L06 — a lógica sem código no APP INTEIRO (happy-dom, fixture SINTÉTICA `logic`): os critérios pela INTERFACE, como a
 * pessoa faria (cliques nos controles; o store só para conferir):
 *
 * - Formatar › Lógica: "Visível quando Placar ≥ 3" com **Definir…** e só o "3" digitado; vários objetos = 1 entrada;
 *   "Testar agora";
 * - Configurações de Ação, modo Objeto: **☑ Mudar variável** num botão que já tem link (sem abrir a lista) e **☑ Dar
 *   item** pelo seletor de itens (sem aspas);
 * - modo Slide: **Avançar após 2 s para: Próximo slide / Slide…**, **Mostrar na sequência só quando…**, **Só deixar
 *   avançar quando…**, **Regras do Slide** (+ Quando [condição]), **Minigame deste slide** (Se vencer pelo seletor de
 *   slide, sem o JSON do Objeto), **Regras do capítulo que valem aqui** e o modo Capítulo;
 * - **Se/Senão em blocos**: "+ Senão, se…" desenhado plano, o JSON é o `if` de sempre;
 * - selos (ƒ ⏱ ↷ ⛔ ✦) na faixa e na Classificação; "ƒ" no Painel de Seleção e no palco (tracejado quando falsa);
 *   a janela Link avisa do slide com condição de sequência.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Action, Interactions } from '@vnbobo/format';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App.tsx';
import { actionsExt, setActionsExt } from '../src/actions/view.ts';
import { rawSlide, readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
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

function select(store: EditorStore, slide: string, objects: string[] = []): void {
  act(() => {
    store.getState().select({ slide, slides: [slide], objects });
    store.getState().setView({ focus: objects.length ? 'canvas' : 'slides' });
  });
}

const click = (el: Element): void => act(() => void fireEvent.click(el));

/** Digita num campo de edição pendente e sai (o "fora" que grava). */
function type(input: HTMLInputElement, text: string): void {
  act(() => void fireEvent.focus(input));
  act(() => void fireEvent.change(input, { target: { value: text } }));
  act(() => void fireEvent.blur(input));
}

/** Escolhe uma opção de uma lista suspensa do Fluent pelo NOME visível. */
async function choose(combo: HTMLElement, name: string | RegExp): Promise<void> {
  click(combo);
  const option = await screen.findByRole('option', { name });
  click(option);
}

async function openPane(store: EditorStore, mode: 'object' | 'slide' | 'chapter', focus: string | null = null) {
  act(() => {
    setActionsExt(store, { mode, focus: focus as never });
    store.getState().setView({ taskPane: 'actions' });
  });
  return screen.findByTestId('actions-pane');
}

describe('L06 — Formatar › Lógica', () => {
  it('"Visível quando Placar ≥ 3": Definir… e só o "3" digitado; 2 objetos = 1 entrada; Testar agora', async () => {
    const store = await openApp();
    select(store, 'jogo.s2', ['jogo.s2/1']);
    act(() => {
      setFormatExt({ store, source: null, assets: null }, { mode: 'object', tab: 'size' });
      store.getState().setView({ taskPane: 'format' });
    });
    const pane = await screen.findByTestId('format-pane');
    const section = await waitFor(() => pane.querySelector('[data-format-section="logic.conditions"]') as HTMLElement);
    expect(within(section).getByText('Lógica')).toBeTruthy();
    const before = entries(store);
    click(section.querySelector('[data-condition-define="logic.visibleWhen"]') as HTMLElement);
    expect(readObject(doc(store), 'jogo.s2', 'jogo.s2/1')?.visibleWhen).toBe('Placar >= 1');
    const value = await waitFor(
      () => section.querySelector('input[data-field="logic.visibleWhen.value"]') as HTMLInputElement,
    );
    type(value, '3');
    expect(readObject(doc(store), 'jogo.s2', 'jogo.s2/1')?.visibleWhen).toBe('Placar >= 3');
    expect(entries(store)).toBe(before + 2);
    expect(section.querySelector('[data-condition-text="logic.visibleWhen"]')?.textContent).toBe('Placar ≥ 3');
    // Testar agora (sem prévia: os valores iniciais — Placar 0)
    click(section.querySelector('[data-condition-test="logic.visibleWhen"]') as HTMLElement);
    expect(section.querySelector('[data-condition-result="logic.visibleWhen"]')?.textContent).toBe(
      'Falsa com os valores iniciais.',
    );
    // o "ƒ" no palco, TRACEJADO (falsa agora), e no Painel de Seleção
    await waitFor(() => expect(document.querySelector('[data-logic-mark="jogo.s2/1"][data-logic-off]')).not.toBeNull());
    // dois objetos selecionados: Habilitado quando para os dois numa entrada
    select(store, 'jogo.s2', ['jogo.s2/1', 'jogo.s2/2']);
    const sec2 = await waitFor(
      () => screen.getByTestId('format-pane').querySelector('[data-format-section="logic.conditions"]') as HTMLElement,
    );
    expect(sec2.textContent).toMatch(/Vale para os 2 objetos selecionados/);
    const n = entries(store);
    click(sec2.querySelector('[data-condition-define="logic.enabledWhen"]') as HTMLElement);
    expect(entries(store)).toBe(n + 1);
    expect(readObject(doc(store), 'jogo.s2', 'jogo.s2/1')?.enabledWhen).toBe('Placar >= 1');
    expect(readObject(doc(store), 'jogo.s2', 'jogo.s2/2')?.enabledWhen).toBe('Placar >= 1');
    expect(sec2.textContent).toMatch(/Desabilitado = tocar não faz nada/);
    expect(savedProblems(doc(store))).toEqual([]);
  });
});

describe('L06 — Configurações de Ação, modo Objeto', () => {
  it('☑ Mudar variável num botão que JÁ tem link (sem abrir a lista) e ☑ Dar item pelo seletor (sem aspas)', async () => {
    const store = await openApp();
    select(store, 'jogo.s3', ['jogo.s3/2']); // "Voltar" → Ir para Centro
    const pane = await openPane(store, 'object');
    const list = (): Action[] => (readObject(doc(store), 'jogo.s3', 'jogo.s3/2')?.on as Interactions).click ?? [];
    expect(within(pane).getByLabelText('Hiperlink para:')).toBeTruthy();
    const n = entries(store);
    click(within(pane).getByLabelText('Mudar variável:'));
    expect(list()).toEqual([
      { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
      { do: 'goto', slide: 'jogo.s1' },
    ]);
    expect(entries(store)).toBe(n + 1);
    // continua no modo simples (o rádio do Hiperlink, sem a lista)
    expect((within(pane).getByLabelText('Hiperlink para:') as HTMLInputElement).checked).toBe(true);
    expect(pane.querySelector('[data-add-action="click"]')).toBeNull();
    // Subtrair 2
    await choose(within(pane).getByLabelText('Mudar variável: operação'), 'Subtrair');
    type(pane.querySelector('input[data-field="click.setVar.value"]') as HTMLInputElement, '2');
    expect(list()[0]).toEqual({ do: 'setVar', name: 'Placar', op: 'add', value: '-2' });
    // Dar item: a tabela de itens chega; o item pelo NOME
    await waitFor(() => expect(doc(store).data['itens']).toBeDefined());
    click(within(pane).getByLabelText('Dar item:'));
    expect(list()[1]).toEqual({ do: 'giveItem', list: 'Itens', item: '"chave"' });
    await choose(within(pane).getByLabelText('Dar item: item'), 'Lanterna');
    expect(list()).toEqual([
      { do: 'setVar', name: 'Placar', op: 'add', value: '-2' },
      { do: 'giveItem', list: 'Itens', item: '"lanterna"' },
      { do: 'goto', slide: 'jogo.s1' },
    ]);
    // desmarcar volta à lista de antes
    click(within(pane).getByLabelText('Mudar variável:'));
    click(within(pane).getByLabelText('Dar item:'));
    expect(list()).toEqual([{ do: 'goto', slide: 'jogo.s1' }]);
    // "Mais ações (lista)" ainda existe para o resto
    click(within(pane).getByLabelText('Mais ações (lista)'));
    await waitFor(() => expect(pane.querySelector('[data-add-action="click"]')).not.toBeNull());
    expect(savedProblems(doc(store))).toEqual([]);
  });

  it('o painel SEGUE a seleção (outro objeto = modo Objeto dele) e Se/Senão em blocos com "+ Senão, se…"', async () => {
    const store = await openApp();
    select(store, 'jogo.s2');
    const pane = await openPane(store, 'slide');
    expect(pane.querySelector('[data-actions-slide="jogo.s2"]')).not.toBeNull();
    select(store, 'jogo.s2', ['jogo.s2/1']);
    await waitFor(() => expect(actionsExt(store.getState().view).mode).toBe('object'));
    await waitFor(() =>
      expect(screen.getByTestId('actions-pane').querySelector('[data-actions-object="jogo.s2/1"]')).not.toBeNull(),
    );
    // o Aro tem [Somar 1, Dar item] = modo simples com as duas caixas
    const p = screen.getByTestId('actions-pane');
    expect((within(p).getByLabelText('Mudar variável:') as HTMLInputElement).checked).toBe(true);
    expect((within(p).getByLabelText('Dar item:') as HTMLInputElement).checked).toBe(true);
    click(within(p).getByLabelText('Mais ações (lista)'));
    const add = await waitFor(() => p.querySelector('[data-add-action="click"]') as HTMLElement);
    click(add);
    click(await screen.findByRole('option', { name: 'Se… senão' }));
    const click3 = (): Action[] => (readObject(doc(store), 'jogo.s2', 'jogo.s2/1')?.on as Interactions).click ?? [];
    expect(click3()[2]).toEqual({ do: 'if', cond: 'Placar >= 1', then: [] });
    const block = await waitFor(() => p.querySelector('[data-action-block="if"]') as HTMLElement);
    expect(block.querySelector('[data-action-phrase="click.2"]')?.textContent).toBe('Se Placar ≥ 1');
    expect(block.querySelector('[data-if-clauses="click.2"]')?.textContent).toMatch(/Então/);
    click(within(block).getByRole('button', { name: 'Senão, se…' }));
    expect(click3()[2]).toEqual({
      do: 'if',
      cond: 'Placar >= 1',
      then: [],
      else: [{ do: 'if', cond: 'Placar >= 1', then: [] }],
    });
    await waitFor(() => expect(block.textContent).toMatch(/Senão, se/));
    // a ação vai para DENTRO do "Então" pelo "Adicionar ação…" da sublista
    const addThen = block.querySelector('[data-add-action="click.2.then"]') as HTMLElement;
    click(addThen);
    click(await screen.findByRole('option', { name: 'Próximo slide' }));
    expect((click3()[2] as { then: Action[] }).then).toEqual([{ do: 'next' }]);
    expect(savedProblems(doc(store))).toEqual([]);
  });
});

describe('L06 — Configurações de Ação, modo Slide e Capítulo', () => {
  it('Avançar após 2 s para: Próximo slide → Slide… Falhou; Mostrar na sequência; Só deixar avançar; Regras do Slide', async () => {
    const store = await openApp();
    select(store, 'jogo.s2');
    const pane = await openPane(store, 'slide');
    const ms = pane.querySelector('input[data-field="slide.advanceAfter.ms"]') as HTMLInputElement;
    type(ms, '2');
    expect(rawSlide(doc(store), 'jogo.s2')?.advance.afterMs).toBe(2000);
    expect(within(pane).getByLabelText('Avançar após: para').textContent).toMatch(
      /Próximo slide \(Lugar B \(slide 3\)\)/,
    );
    await choose(within(pane).getByLabelText('Avançar após: para'), 'Slide…');
    const s = rawSlide(doc(store), 'jogo.s2')!;
    expect(s.advance.afterMs).toBeUndefined();
    expect(s.timers).toEqual([{ id: s.timers![0]!.id, afterMs: 2000, actions: [{ do: 'goto', slide: 'jogo.s3' }] }]);
    // o slide pelo seletor (miniaturas e busca)
    click(within(pane).getByLabelText('Avançar após: slide'));
    const picker = await screen.findByTestId('slide-picker');
    act(() => void fireEvent.change(screen.getByLabelText('Procurar slide'), { target: { value: 'Falhou' } }));
    const row = await waitFor(() => picker.querySelector('[data-slide="jogo.s6"]') as HTMLElement);
    click(row);
    click(screen.getByTestId('slide-field-ok'));
    expect(rawSlide(doc(store), 'jogo.s2')?.timers?.[0]?.actions).toEqual([{ do: 'goto', slide: 'jogo.s6' }]);
    // o selo ⏱ na miniatura, com a frase
    await waitFor(() => {
      const badge = document.querySelector(
        '[data-testid="thumbnails"] [data-slide="jogo.s2"] [data-testid="strip-badges"] span',
      );
      expect(badge?.textContent).toBe('⏱');
      expect(badge?.getAttribute('title')).toBe('Avançar após 2 s para: Falhou (slide 6)');
    });
    // Mostrar na sequência só quando… (com a cópia da seção) e Só deixar avançar quando…
    click(pane.querySelector('[data-condition-define="slide.showWhen"]') as HTMLElement);
    expect(rawSlide(doc(store), 'jogo.s2')?.showWhen).toBe('Placar >= 1');
    expect(doc(store).project.chapters[0]!.sections[0]!.conditional?.['jogo.s2']).toBe('Placar >= 1');
    expect(pane.textContent).toMatch(/Um link para ele entra mesmo assim/);
    click(pane.querySelector('[data-condition-define="slide.advanceWhen"]') as HTMLElement);
    expect(rawSlide(doc(store), 'jogo.s2')?.advance.when).toBe('Placar >= 1');
    // Regras do Slide: + Quando [condição] → a regra com ID e a lista de ações dela
    const rules = pane.querySelector('[data-rule-list="rules"]') as HTMLElement;
    click(rules.querySelector('[data-rule-add="when"]') as HTMLElement);
    const w = rawSlide(doc(store), 'jogo.s2')!.watches![0]!;
    expect(w).toMatchObject({ when: 'Placar >= 1', actions: [] });
    expect(w.id).toMatch(/^w/);
    const form = await waitFor(() => rules.querySelector('[data-rule-form="rules.watch.0"]') as HTMLElement);
    click(form.querySelector('[data-add-action="rules.watch.0.actions"]') as HTMLElement);
    click(await screen.findByRole('option', { name: 'Ir para o slide…' }));
    expect(rawSlide(doc(store), 'jogo.s2')!.watches![0]!.actions).toHaveLength(1);
    expect(rules.querySelector('[data-rule-phrase="rules.watch:0"]')?.textContent).toMatch(
      /^Quando Placar ≥ 1: Ir para:/,
    );
    // Mais… › + A cada N segundos
    click(rules.querySelector('[data-rule-add="more"]') as HTMLElement);
    click(await screen.findByRole('menuitem', { name: '+ A cada N segundos' }));
    expect(rawSlide(doc(store), 'jogo.s2')!.timers!.at(-1)).toMatchObject({ afterMs: 1000, repeat: true, actions: [] });
    expect(savedProblems(doc(store))).toEqual([]);
  });

  it('Minigame deste slide sem o JSON do Objeto; Regras do capítulo que valem aqui; modo Capítulo', async () => {
    const store = await openApp();
    select(store, 'jogo.s3');
    const pane = await openPane(store, 'slide', 'module');
    await choose(within(pane).getByLabelText('Minigame'), 'Heli (script de exemplo)');
    expect(rawSlide(doc(store), 'jogo.s3')?.module).toEqual({ module: 'heli' });
    click(within(pane).getByLabelText('Se vencer (e ao pular): ir para'));
    const picker = await screen.findByTestId('slide-picker');
    act(() => void fireEvent.change(screen.getByLabelText('Procurar slide'), { target: { value: 'Fim' } }));
    click(await waitFor(() => picker.querySelector('[data-slide="jogo.s8"]') as HTMLElement));
    click(screen.getByTestId('slide-field-ok'));
    expect(rawSlide(doc(store), 'jogo.s3')?.module).toEqual({
      module: 'heli',
      onWin: [{ do: 'goto', slide: 'jogo.s8' }],
    });
    // Regras do capítulo que valem aqui (só leitura) → Editar Regras do Capítulo…
    expect(screen.getByTestId('chapter-rules-here').textContent).toBe('Quando Vida ≤ 0: Fim de jogo: Falhou (slide 6)');
    click(screen.getByTestId('edit-chapter-rules'));
    await waitFor(() => expect(actionsExt(store.getState().view).mode).toBe('chapter'));
    const ch = await waitFor(
      () => screen.getByTestId('actions-pane').querySelector('[data-rule-list="chapterRules"]') as HTMLElement,
    );
    expect(ch.textContent).toMatch(/Quando Vida ≤ 0: Fim de jogo: Falhou \(slide 6\)/);
    click(ch.querySelector('[data-rule-add="when"]') as HTMLElement);
    expect(doc(store).project.chapters[0]!.watches).toHaveLength(2);
    expect(savedProblems(doc(store))).toEqual([]);
  });
});

describe('L06 — correção final: "Avançar após" × Regras do Slide; "Expressão…" do construtor', () => {
  const timerRows = (rules: HTMLElement): number => rules.querySelectorAll('[data-rule-kind="timer"]').length;
  const advanceKind = (pane: HTMLElement): string | null =>
    pane.querySelector('[data-advance-after]')?.getAttribute('data-advance-after') ?? null;
  async function more(rules: HTMLElement, name: string): Promise<void> {
    click(rules.querySelector('[data-rule-add="more"]') as HTMLElement);
    click(await screen.findByRole('menuitem', { name }));
  }

  it('"+ Outro temporizador (Após)" num slide sem "Avançar após" aparece NA LISTA e o controle de cima não muda', async () => {
    const store = await openApp();
    select(store, 'jogo.s2');
    const pane = await openPane(store, 'slide', 'rules');
    const rules = pane.querySelector('[data-rule-list="rules"]') as HTMLElement;
    expect(advanceKind(pane)).toBe('none');
    await more(rules, '+ Outro temporizador (Após N segundos)');
    const s = rawSlide(doc(store), 'jogo.s2')!;
    expect(s.timers).toEqual([{ id: s.timers![0]!.id, afterMs: 5000, repeat: false, actions: [] }]);
    await waitFor(() => expect(timerRows(rules)).toBe(1));
    expect(rules.textContent).not.toMatch(/Nenhuma regra/);
    expect(advanceKind(pane)).toBe('none');
    // a frase inteira na dica do botão da regra (o painel estreito corta com reticências)
    expect(rules.querySelector('[data-rule-phrase="rules.timer:0"]')?.getAttribute('title')).toBe('Após 5 s: nada');
    expect(savedProblems(doc(store))).toEqual([]);
  });

  it('com "Avançar após 2 s → Próximo slide", o "Outro temporizador" fica nas regras e mudar os segundos NÃO apaga nada', async () => {
    const store = await openApp();
    select(store, 'jogo.s8');
    const pane = await openPane(store, 'slide', 'rules');
    const ms = (): HTMLInputElement =>
      pane.querySelector('input[data-field="slide.advanceAfter.ms"]') as HTMLInputElement;
    type(ms(), '2');
    expect(rawSlide(doc(store), 'jogo.s8')?.advance.afterMs).toBe(2000);
    const rules = pane.querySelector('[data-rule-list="rules"]') as HTMLElement;
    await more(rules, '+ Outro temporizador (Após N segundos)');
    await waitFor(() => expect(timerRows(rules)).toBe(1));
    expect(advanceKind(pane)).toBe('next');
    expect(ms().value).toBe('2');
    expect(within(pane).getByLabelText('Avançar após: para').textContent).toMatch(/^Próximo slide/);
    expect(screen.getByTestId('advance-after-also-rules').textContent).toMatch(/o que navegar primeiro vence/);
    type(ms(), '3');
    const s = rawSlide(doc(store), 'jogo.s8')!;
    expect(s.advance.afterMs).toBe(3000);
    expect(s.timers).toEqual([{ id: s.timers![0]!.id, afterMs: 5000, repeat: false, actions: [] }]);
    expect(timerRows(rules)).toBe(1);
    expect(savedProblems(doc(store))).toEqual([]);
  });

  it('"A cada" → "Após" na 1ª regra: continua na lista (repeat: false) e o controle de cima continua sem tempo', async () => {
    const store = await openApp();
    select(store, 'jogo.s7');
    const pane = await openPane(store, 'slide', 'rules');
    const rules = pane.querySelector('[data-rule-list="rules"]') as HTMLElement;
    await more(rules, '+ A cada N segundos');
    await waitFor(() => expect(timerRows(rules)).toBe(1));
    const form = await waitFor(() => rules.querySelector('[data-rule-form="rules.timer.0"]') as HTMLElement);
    await choose(within(form).getByLabelText('Temporizador: tipo'), 'Após');
    const s = rawSlide(doc(store), 'jogo.s7')!;
    expect(s.timers).toEqual([{ id: s.timers![0]!.id, afterMs: 1000, repeat: false, actions: [] }]);
    await waitFor(() =>
      expect(rules.querySelector('[data-rule-phrase="rules.timer:0"]')?.textContent).toBe('Após 1 s: nada'),
    );
    expect(timerRows(rules)).toBe(1);
    expect(advanceKind(pane)).toBe('none');
    // e de volta: "A cada" = repeat: true
    await choose(within(form).getByLabelText('Temporizador: tipo'), 'A cada');
    expect(rawSlide(doc(store), 'jogo.s7')!.timers![0]!.repeat).toBe(true);
    expect(savedProblems(doc(store))).toEqual([]);
  });

  it('"Expressão…" abre a caixa livre com o texto atual (Regras do Slide e Formatar › Lógica) e grava a condição composta', async () => {
    const store = await openApp();
    select(store, 'jogo.s7');
    const pane = await openPane(store, 'slide', 'rules');
    const rules = pane.querySelector('[data-rule-list="rules"]') as HTMLElement;
    click(rules.querySelector('[data-rule-add="when"]') as HTMLElement);
    expect(rawSlide(doc(store), 'jogo.s7')!.watches![0]!.when).toBe('Placar >= 1');
    const form = await waitFor(() => rules.querySelector('[data-rule-form="rules.watch.0"]') as HTMLElement);
    const n = entries(store);
    await choose(within(form).getByLabelText('Condição: tipo'), 'Expressão…');
    // nada gravado só por escolher o modo; a caixa aparece com o texto de agora
    expect(entries(store)).toBe(n);
    const box = await waitFor(
      () => form.querySelector('input[data-field="rules.watch.0.when.expr"]') as HTMLInputElement,
    );
    expect(box.value).toBe('Placar >= 1');
    expect(within(form).getByLabelText('Condição: tipo').textContent).toBe('Expressão…');
    type(box, 'Placar >= 3 and Vida > 0');
    expect(rawSlide(doc(store), 'jogo.s7')!.watches![0]!.when).toBe('Placar >= 3 and Vida > 0');
    expect(form.querySelector('[data-condition-text="rules.watch.0.when"]')?.textContent).toBe('Placar ≥ 3 e Vida > 0');
    // de volta a "Uma variável…" (o texto composto não cabe nela: o construtor recomeça)
    await choose(within(form).getByLabelText('Condição: tipo'), 'Uma variável…');
    expect(form.querySelector('input[data-field="rules.watch.0.when.expr"]')).toBeNull();
    expect(rawSlide(doc(store), 'jogo.s7')!.watches![0]!.when).toBe('Placar >= 1');
    // Formatar › Lógica: Definir… → Expressão… → a caixa (o caminho que faltava nos campos com Definir…)
    select(store, 'jogo.s2', ['jogo.s2/1']);
    act(() => {
      setFormatExt({ store, source: null, assets: null }, { mode: 'object', tab: 'size' });
      store.getState().setView({ taskPane: 'format' });
    });
    const fmt = await screen.findByTestId('format-pane');
    const section = await waitFor(() => fmt.querySelector('[data-format-section="logic.conditions"]') as HTMLElement);
    click(section.querySelector('[data-condition-define="logic.visibleWhen"]') as HTMLElement);
    await choose(within(section).getByLabelText('Visível quando: tipo'), 'Expressão…');
    const expr = await waitFor(
      () => section.querySelector('input[data-field="logic.visibleWhen.expr"]') as HTMLInputElement,
    );
    expect(expr.value).toBe('Placar >= 1');
    type(expr, 'Placar >= 1 and has(Itens, "chave")');
    expect(readObject(doc(store), 'jogo.s2', 'jogo.s2/1')?.visibleWhen).toBe('Placar >= 1 and has(Itens, "chave")');
    // texto inválido fica vermelho e NÃO grava
    type(expr, 'Placar >=');
    expect(expr.getAttribute('aria-invalid')).toBe('true');
    expect(readObject(doc(store), 'jogo.s2', 'jogo.s2/1')?.visibleWhen).toBe('Placar >= 1 and has(Itens, "chave")');
    expect(savedProblems(doc(store))).toEqual([]);
  });
});

describe('L06 — o que dispara sozinho nunca é invisível', () => {
  it('selos na faixa e na Classificação; ƒ no Painel de Seleção; a janela Link marca o slide com condição', async () => {
    const store = await openApp();
    const badge = (slide: string, root = '[data-testid="thumbnails"]') =>
      document.querySelector(`${root} [data-slide="${slide}"] [data-testid="strip-badges"] span`);
    await waitFor(() => expect(badge('jogo.s1')?.textContent).toBe('⛔'));
    expect(badge('jogo.s3')?.textContent).toBe('✦');
    expect(badge('jogo.s3')?.getAttribute('title')).toBe(
      'Quando Placar ≥ 3: Ir para: Bônus (slide 5) · Quando Vida mudar: Mensagem: "Vida: {Vida}"',
    );
    expect(badge('jogo.s4')?.textContent).toBe('⏱');
    expect(badge('jogo.s5')?.textContent).toBe('↷');
    expect(badge('jogo.s9')?.textContent).toBe('ƒ');
    // Classificação de Slides
    act(() => store.getState().setView({ mode: 'sorter' }));
    await waitFor(() => expect(document.querySelectorAll('[data-testid="strip-badges"]').length).toBeGreaterThan(0));
    act(() => store.getState().setView({ mode: 'normal' }));
    // Painel de Seleção: o ƒ
    select(store, 'jogo.s9');
    act(() => store.getState().setView({ taskPane: 'selection' }));
    await waitFor(() => {
      const b = document.querySelector('[data-role-badge="logic.conditions"]');
      expect(b?.textContent).toBe('ƒ');
    });
    // Ctrl+K: a lista avisa dos slides com condição; escolher um mostra o aviso
    select(store, 'jogo.s2', ['jogo.s2/2']);
    act(() => void fireEvent.keyDown(window, { key: 'k', ctrlKey: true }));
    const dialog = await screen.findByTestId('link-dialog');
    expect(within(dialog).getByTestId('link-conditional-list').textContent).toMatch(/Bônus \(slide 5\)/);
    const picker = within(dialog).getByTestId('slide-picker');
    act(() => void fireEvent.change(within(dialog).getByLabelText('Procurar slide'), { target: { value: 'Bônus' } }));
    click(await waitFor(() => picker.querySelector('[data-slide="jogo.s5"]') as HTMLElement));
    expect(within(dialog).getByTestId('link-conditional').textContent).toMatch(
      /Mostrar na sequência só quando Placar ≥ 3.*o link entra mesmo assim/,
    );
  });
});
