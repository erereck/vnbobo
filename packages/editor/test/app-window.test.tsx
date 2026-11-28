/**
 * Janela do editor (E03) em happy-dom com a fixture sintética: KeyTips navegando a faixa SÓ com o
 * teclado (inclusive um grupo recolhido e com uma FORMA selecionada no palco; letra sobre a vaga de
 * um controle real), menus de contexto, Pesquisar com lista suspensa, Arquivo › Opções (perfil de
 * teclado), faixa que NÃO re-renderiza ao trocar de slide (≤ 1), cópias de medida com o estado
 * congelado (renovado a cada abertura), JSON do Objeto, barra de status (avisos, ▶, dica de
 * teclado), faixa recolhida lembrada; pedidos das outras tarefas (botão da mensagem — E01; abridor
 * da janela — E02) e a fonte anterior descartada ao trocar de projeto/fechar. Revisão de 14/10
 * (17h): seções de Opções de outras tarefas chamadas no OK; grupo recolhido que fecha depois de um
 * comando e quando deixa de estar recolhido; faixa recolhida que mostra a aba POR CIMA (espiada) sem
 * desrecolher; código Alt do Windows (Alt + teclado numérico) que não roda KeyTips.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// esperas folgadas: o app inteiro em happy-dom custa 3–10 s por teste numa máquina ociosa e passou
// dos 30 s com o portão disputando a CPU com outros agentes (13/10: 6 arquivos de app em paralelo)
configure({ asyncUtilTimeout: 60_000 });
vi.setConfig({ testTimeout: 120_000 });
import { useEffect, useLayoutEffect } from 'react';
import { App } from '../src/app/App.tsx';
import { EditorEnvProvider, useEditor } from '../src/app/env.tsx';
import type { OptionSectionProps } from '../src/app/extensions.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { OptionsDialog, OVERLAYS } from '../src/app/preferences.overlay.tsx';
import { OPTIONS_EXT } from '../src/app/preferences.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import type { DocCommand } from '../src/doc/command.ts';
import { setSlidesHidden } from '../src/doc/commands/slides.ts';
import { orderedSlideIds } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { openProjectInto } from '../src/io/open.ts';
import { closeProject, openInEditor } from '../src/io/opener.ts';
import { registerSwitchGuard, sessionOf } from '../src/io/session.ts';
import { isSwitchable } from '../src/io/switchable.ts';
import {
  createControlRegistry,
  PLANNED_CONTROLS,
  RibbonControlRegistry,
  type RibbonControlProps,
} from '../src/ribbon/controls.ts';
import { keyTipBox } from '../src/ribbon/KeyTips.tsx';
import { OPEN_GROUP_EXT, PEEK_EXT, Ribbon, ribbonRenders } from '../src/ribbon/Ribbon.tsx';
import { RIBBON_TABS } from '../src/ribbon/tabs.ts';
import { setWarnings } from '../src/status/warnings.ts';
import { fixtureFiles, fixtureSource, fixtureStore, seqUlid } from './support.ts';

/**
 * O MESMO conjunto de comandos do app. Outras tarefas entregam comandos enquanto o E03 trabalha:
 * os testes escolhem "um planejado" na hora (não fixam qual).
 */
const REG = createRegistry();
const CONTROLS = createControlRegistry();
const PENDING_HOME = RIBBON_TABS[0]!.groups
  .flatMap((g) => g.items)
  .flatMap((i) => ('command' in i && REG.get(i.command)?.pending ? [i.command] : []));
const isPending = (id: string): boolean => !!REG.get(id)?.pending;

const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

async function openFixture() {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: fixtureSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

const slideCount = (store: ReturnType<typeof createEditorStore>) =>
  orderedSlideIds(store.getState().doc!.project).length;

const press = (key: string, init: Partial<KeyboardEventInit> = {}) =>
  act(() => void fireEvent.keyDown(window, { key, ...init }));
const altTap = () =>
  act(() => {
    fireEvent.keyDown(window, { key: 'Alt', altKey: true });
    fireEvent.keyUp(window, { key: 'Alt' });
  });
/** Clique/toque "inteiro" (aperta e solta): o botão apertado faz do Alt um modificador do mouse. */
const pointerTap = (el: Element | Window) =>
  act(() => {
    fireEvent.pointerDown(el, { buttons: 1 });
    fireEvent.pointerUp(el);
  });
/** Letras (badge) do alvo de KeyTip. */
const tipOf = (target: string): string | null =>
  document.querySelector(`[data-testid="keytips"] [data-keytip-for="${target}"]`)?.textContent ?? null;
const typeTip = (tip: string) => {
  for (const ch of tip) press(ch.toLowerCase());
};

/**
 * Larguras FALSAS da faixa (happy-dom não mede): a faixa tem `width()` px e cada grupo 260/240/220
 * px nas etapas 0/1/2 (o botão recolhido, 76) — com 1.500, 7 × 220 = 1.540 não cabe: depois de
 * TODOS encolherem, só a Edição recolhe; com 3.000 tudo cabe como desenhado. `resize()` avisa o
 * `ResizeObserver` da faixa (o que olha a barra `role="toolbar"`), como quando a janela muda de
 * largura.
 */
function fakeRibbonLayout(width: () => number): { resize(): void; restore(): void } {
  const proto = HTMLElement.prototype;
  const saved = (['offsetWidth', 'clientWidth'] as const).map(
    (name) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const,
  );
  const live = new Map<object, { cb: ResizeObserverCallback; targets: Set<Element> }>();
  Object.defineProperty(proto, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      const m = this.dataset['measure'];
      if (!m) return 0;
      const stage = Number(m.split(':')[1]);
      return stage === 3 ? 76 : 260 - stage * 20; // 3 = o botão do grupo recolhido
    },
  });
  Object.defineProperty(proto, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('role') === 'toolbar' ? width() : 0;
    },
  });
  class FakeResizeObserver {
    constructor(cb: ResizeObserverCallback) {
      live.set(this, { cb, targets: new Set() });
    }
    observe(target: Element): void {
      live.get(this)?.targets.add(target);
    }
    unobserve(target: Element): void {
      live.get(this)?.targets.delete(target);
    }
    disconnect(): void {
      live.delete(this);
    }
  }
  // o posicionamento do Fluent, em `NODE_ENV=test`, TROCA o `ResizeObserver` da janela por um mudo a
  // cada dica/popover aberto (`createResizeObserver`): a falsa fica presa até o `restore()`
  const savedRO = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    get: () => FakeResizeObserver,
    set: () => undefined,
  });
  return {
    resize: () =>
      act(() => {
        for (const [ro, { cb, targets }] of [...live]) {
          const bar = [...targets].find((t) => t.getAttribute('role') === 'toolbar');
          if (bar) cb([{ target: bar } as ResizeObserverEntry], ro as ResizeObserver);
        }
      }),
    restore: () => {
      for (const [name, d] of saved) {
        if (d) Object.defineProperty(proto, name, d);
        else delete (proto as unknown as Record<string, unknown>)[name];
      }
      if (savedRO) Object.defineProperty(globalThis, 'ResizeObserver', savedRO);
    },
  };
}

/** O grupo `id` está recolhido na faixa visível? */
const groupCollapsed = (id: string): boolean =>
  !!document.querySelector(`[data-keytip-scope="body"] > [data-group="${id}"][data-collapsed="true"]`);

/**
 * Janelas e menus do Fluent animam ao fechar; desmontar no meio CANCELA a animação. No navegador
 * a promessa `finished` cancelada nasce "tratada" (especificação Web Animations); no happy-dom não
 * — vira "unhandled rejection" no Vitest. Aqui fazemos o que o navegador faz.
 */
beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('KeyTips (Alt): a faixa inteira pelo teclado', () => {
  it('Alt mostra as letras das abas, do Arquivo e do Acesso Rápido; aba → itens → comando roda', async () => {
    const store = await openFixture();
    altTap();
    expect(store.getState().view.keyTips).toBe(true);
    await waitFor(() => expect(tipOf('tab:home')).toBe('C'));
    expect(tipOf('file')).toBe('A');
    expect(tipOf('qat:file.save')).toBe('1');
    expect(tipOf('search')).toBe('Q');
    // Exibir (X) → letras dos itens; a do "Guia Desenvolvedor" liga a guia
    press('x');
    expect(store.getState().view.ribbonTab).toBe('view');
    await waitFor(() => expect(tipOf('command:view.developer')).toBeTruthy());
    expect(document.querySelector('[data-testid="keytips"]')?.getAttribute('data-level')).toBe('tab');
    typeTip(tipOf('command:view.developer')!);
    expect(store.getState().view.developer).toBe(true);
    expect(store.getState().view.keyTips).toBe(false);
    expect(document.querySelector('[data-testid="keytips"]')).toBeNull();
    // Página Inicial (C) → Novo Slide
    altTap();
    press('c');
    await waitFor(() => expect(tipOf('command:slide.new')).toBeTruthy());
    typeTip(tipOf('command:slide.new')!);
    expect(slideCount(store)).toBe(5);
  });

  it('Esc volta um nível; F10 também abre; Backspace apaga; letra sem alvo é ignorada; planejado avisa', async () => {
    const store = await openFixture();
    press('F10');
    expect(store.getState().view.keyTips).toBe(true);
    press('c');
    await waitFor(() => expect(tipOf('command:text.bold')).toBe('1'));
    press('Escape');
    expect(store.getState().view.ext['keyTips']).toMatchObject({ level: 'root' });
    press('7'); // nenhuma letra "7" no nível de cima: ignorada (como no Office)
    expect(store.getState().view.keyTips).toBe(true);
    press('Escape');
    expect(store.getState().view.keyTips).toBe(false);
    // letra de 2 caracteres: a 1ª filtra, Backspace volta
    altTap();
    press('c');
    await waitFor(() => expect(tipOf('command:slide.duplicate')).toBeTruthy());
    const two = [...document.querySelectorAll('[data-keytip-badge]')]
      .map((b) => b.textContent ?? '')
      .find((t) => t.length === 2)!;
    press(two[0]!.toLowerCase());
    expect(store.getState().view.ext['keyTips']).toMatchObject({ level: 'tab', typed: two[0] });
    await waitFor(() =>
      expect(
        [...document.querySelectorAll('[data-keytip-badge]')].every((b) => b.textContent!.startsWith(two[0]!)),
      ).toBe(true),
    );
    press('Backspace');
    expect(store.getState().view.ext['keyTips']).toMatchObject({ typed: '' });
    // um botão ainda planejado: a letra avisa "em breve" e fecha
    const planned = PENDING_HOME[0];
    if (planned) {
      typeTip(tipOf(`command:${planned}`)!);
      expect(store.getState().view.keyTips).toBe(false);
      expect(store.getState().messages.at(-1)?.text).toBe(
        `${REG.get(planned)!.label}: em breve (tarefa ${REG.get(planned)!.pending}).`,
      );
    }
  });

  it('Ctrl+tecla com as letras na tela fecha e o atalho roda; clique fecha', async () => {
    const store = await openFixture();
    altTap();
    press('d', { ctrlKey: true });
    expect(store.getState().view.keyTips).toBe(false);
    expect(slideCount(store)).toBe(5);
    altTap();
    pointerTap(window);
    expect(store.getState().view.keyTips).toBe(false);
    // Alt usado como modificador (Alt+F10) não abre as letras
    act(() => {
      fireEvent.keyDown(window, { key: 'Alt', altKey: true });
      fireEvent.keyDown(window, { key: 'F10', altKey: true });
      fireEvent.keyUp(window, { key: 'Alt' });
    });
    expect(store.getState().view.keyTips).toBe(false);
    expect(store.getState().view.taskPane).toBe('selection');
  });

  it('Alt+letra SEGURANDO o Alt (Alt+C = Alt, C); Alt+tecla de comando continua sendo o comando', async () => {
    const store = await openFixture();
    act(() => {
      fireEvent.keyDown(window, { key: 'Alt', altKey: true });
      fireEvent.keyDown(window, { key: 'c', altKey: true });
    });
    expect(store.getState().view.ribbonTab).toBe('home');
    expect(store.getState().view.ext['keyTips']).toMatchObject({ level: 'tab', typed: '' });
    // soltar o Alt depois do acorde NÃO fecha as letras (o Alt não foi "sozinho")
    act(() => void fireEvent.keyUp(window, { key: 'Alt' }));
    expect(store.getState().view.keyTips).toBe(true);
    await waitFor(() => expect(tipOf('command:slide.new')).toBeTruthy());
    typeTip(tipOf('command:slide.new')!);
    expect(slideCount(store)).toBe(5);
    // Alt+Q é atalho (Pesquisar): roda o comando, não abre letras
    press('q', { altKey: true });
    expect(store.getState().view.keyTips).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Pesquisar comandos' }));
    act(() => void (document.activeElement as HTMLElement).blur());
    // letra sem KeyTip no nível de cima: a tecla fica com o navegador
    const ev = new KeyboardEvent('keydown', { key: 'w', altKey: true, bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(false);
    expect(store.getState().view.keyTips).toBe(false);
  });

  it('Alt usado com o MOUSE (botão apertado) não abre as KeyTips; o Alt solto é segurado (pedido do E05)', async () => {
    const store = await openFixture();
    // fora do palco (as miniaturas): o contorno do palco (E05, `canvas/keyguard.ts`) não entra na conta
    const area = screen.getByTestId('thumbnails');
    const keyUpAlt = (): boolean => {
      const ev = new KeyboardEvent('keyup', { key: 'Alt', bubbles: true, cancelable: true });
      act(() => void area.dispatchEvent(ev));
      return ev.defaultPrevented;
    };
    const altDown = () => act(() => void fireEvent.keyDown(area, { key: 'Alt', altKey: true }));
    // 1) botão apertado, Alt apertado e solto NO MEIO do arrasto
    act(() => {
      fireEvent.pointerDown(area, { buttons: 1 });
      fireEvent.pointerMove(area, { buttons: 1 });
    });
    altDown();
    expect(keyUpAlt()).toBe(true); // segurado (o navegador não leva o foco à barra dele)
    expect(store.getState().view.keyTips).toBe(false);
    act(() => void fireEvent.pointerUp(area));
    // 2) Alt apertado no arrasto e solto DEPOIS de soltar o botão
    act(() => void fireEvent.pointerDown(area, { buttons: 1 }));
    altDown();
    act(() => void fireEvent.pointerUp(area));
    expect(keyUpAlt()).toBe(true);
    expect(store.getState().view.keyTips).toBe(false);
    // 3) Alt apertado ANTES do clique e solto depois
    altDown();
    pointerTap(area);
    expect(keyUpAlt()).toBe(true);
    expect(store.getState().view.keyTips).toBe(false);
    // 4) o botão solto FORA da janela: o próximo movimento sem botão libera o Alt
    act(() => void fireEvent.pointerDown(area, { buttons: 1 }));
    act(() => void fireEvent.pointerMove(area, { buttons: 0 }));
    // controle: Alt sozinho, sem mouse, abre (e o seguinte fecha)
    altDown();
    expect(keyUpAlt()).toBe(true);
    expect(store.getState().view.keyTips).toBe(true);
    altDown();
    keyUpAlt();
    expect(store.getState().view.keyTips).toBe(false);
  });

  it('código Alt do Windows (Alt + teclado NUMÉRICO) nas Anotações: nenhuma KeyTip roda e o dígito segue', async () => {
    const store = await openFixture();
    press('d', { ctrlKey: true }); // uma alteração: o Desfazer (Acesso Rápido "2") tem o que desfazer
    const notes = screen.getByRole('textbox', { name: 'Anotações' });
    act(() => notes.focus());
    const hist = () => [store.getState().history.past.length, store.getState().history.future.length];
    const start = hist();
    /** Alt segurado + dígitos, como o Windows manda (NumLock ligado: `key` dígito, `code` NumpadN). */
    const altCode = (digits: string, numpad = true): KeyboardEvent[] => {
      const sent: KeyboardEvent[] = [];
      act(() => {
        notes.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', code: 'AltLeft', altKey: true, bubbles: true }));
        for (const d of digits) {
          const init = {
            key: d,
            code: numpad ? `Numpad${d}` : `Digit${d}`,
            location: numpad ? 3 : 0,
            altKey: true,
            bubbles: true,
            cancelable: true,
          };
          const ev = new KeyboardEvent('keydown', init);
          notes.dispatchEvent(ev);
          sent.push(ev);
          notes.dispatchEvent(new KeyboardEvent('keyup', init));
        }
        notes.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', code: 'AltLeft', bubbles: true }));
      });
      return sent;
    };
    // Alt+0233 (é) e Alt+0199 (Ç): antes, o "2" rodava Desfazer, o "3" Refazer e o "1" Salvar
    for (const code of ['0233', '0199']) {
      const sent = altCode(code);
      expect(hist()).toEqual(start);
      expect(store.getState().view.keyTips).toBe(false);
      // nenhum dígito foi consumido: o campo recebe o caractere do código
      expect(sent.map((e) => e.defaultPrevented)).toEqual([false, false, false, false]);
    }
    // com as letras JÁ na tela (Alt solto antes), o código Alt fecha as letras e segue também
    altTap();
    expect(store.getState().view.keyTips).toBe(true);
    const sent = altCode('0233');
    expect(hist()).toEqual(start);
    expect(store.getState().view.keyTips).toBe(false);
    expect(sent.some((e) => e.defaultPrevented)).toBe(false);
    // controle: Alt+2 da fileira de cima continua sendo o "2" do Acesso Rápido (Desfazer)
    act(() => notes.blur());
    altCode('2', false);
    expect(hist()).toEqual([start[0]! - 1, start[1]! + 1]);
  });

  it('FORMA selecionada e foco no PALCO: Alt, C vai à Página Inicial — a letra não vira texto da forma', async () => {
    const store = await openFixture();
    const slide = 'demo.s256';
    const shape = 'demo.s256/3';
    act(() => {
      store.getState().select({ slide, slides: [slide], objects: [shape] });
      store.getState().setView({ focus: 'canvas' });
    });
    const stage = await screen.findByTestId('slide-canvas');
    // a camada de texto (E09) está montada: ela troca o texto da forma quando se começa a digitar
    await waitFor(() => expect(stage.querySelector('[data-text-layer]')).toBeTruthy());
    const original = readObject(store.getState().doc!, slide, shape);
    expect(original?.kind).toBe('shape');
    const entries = store.getState().history.past.length;
    // a tecla nasce no PALCO e atravessa a janela (captura → alvo → bolha), como no navegador
    const key = (k: string) => act(() => void fireEvent.keyDown(stage, { key: k }));
    act(() => {
      fireEvent.keyDown(stage, { key: 'Alt', altKey: true });
      fireEvent.keyUp(stage, { key: 'Alt' });
    });
    expect(store.getState().view.keyTips).toBe(true);
    key('c');
    expect(store.getState().view.editingText).toBeNull();
    expect(store.getState().view.ribbonTab).toBe('home');
    expect(store.getState().view.ext['keyTips']).toMatchObject({ level: 'tab', typed: '' });
    await waitFor(() => expect(tipOf('command:slide.new')).toBeTruthy());
    for (const ch of tipOf('command:slide.new')!) key(ch.toLowerCase());
    expect(slideCount(store)).toBe(5);
    expect(store.getState().view.keyTips).toBe(false);
    expect(store.getState().view.editingText).toBeNull();
    // a forma continua igual e a história só tem o Novo Slide
    expect(readObject(store.getState().doc!, slide, shape)).toEqual(original);
    expect(store.getState().history.past.length).toBe(entries + 1);
    // controle: SEM as letras na tela, a letra no palco continua sendo da forma (começa a editar)
    act(() => {
      store.getState().select({ slide, slides: [slide], objects: [shape] });
      store.getState().setView({ focus: 'canvas' });
    });
    key('x');
    expect(store.getState().view.editingText).toBe(shape);
  });

  it('a letra de um CONTROLE REAL fica sobre ele: a vaga `display: contents` mede pelos filhos', () => {
    // happy-dom não mede: retângulos falsos por elemento
    const rect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
    const slot = document.createElement('span');
    slot.style.display = 'contents';
    const combo = document.createElement('div');
    const wrap = document.createElement('span'); // outro `display: contents` no meio
    const caret = document.createElement('button');
    wrap.append(caret);
    slot.append(combo, wrap);
    document.body.append(slot);
    const zero = rect(0, 0, 0, 0);
    slot.getBoundingClientRect = () => zero;
    wrap.getBoundingClientRect = () => zero;
    combo.getBoundingClientRect = () => rect(300, 40, 120, 24);
    caret.getBoundingClientRect = () => rect(420, 40, 20, 24);
    try {
      // a UNIÃO das caixas dos filhos (descendo pelo `wrap`), não 0 × 0 em 0,0
      expect(keyTipBox(slot)).toMatchObject({ left: 300, top: 40, right: 440, bottom: 64, width: 140, height: 24 });
      // alvo com caixa própria: ela mesma
      expect(keyTipBox(combo)).toMatchObject({ left: 300, width: 120 });
      // sem caixa nenhuma: sem layout (happy-dom) fica o retângulo dele; COM layout, nenhuma letra
      combo.getBoundingClientRect = () => zero;
      caret.getBoundingClientRect = () => zero;
      expect(keyTipBox(slot)).toBe(zero);
      Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => 1280 });
      try {
        expect(keyTipBox(slot)).toBeNull();
      } finally {
        // a propriedade PRÓPRIA sai e volta a valer a do protótipo
        delete (document.documentElement as unknown as Record<string, unknown>)['clientWidth'];
      }
    } finally {
      slot.remove();
    }
  });

  it('grupo RECOLHIDO: "Z…" abre o grupo e mostra as letras dos itens dele; Esc fecha o grupo', async () => {
    // larguras falsas: faixa de 1.500 px — depois de TODOS encolherem, só a Edição recolhe
    const layout = fakeRibbonLayout(() => 1500);
    try {
      const store = await openFixture();
      // Edição (collapseFirst 3) recolhe primeiro; os outros ficam na etapa 2 (só ícone)
      await waitFor(() =>
        expect(document.querySelector('[data-keytip-scope="body"] > [data-collapsed="true"]')).toBeTruthy(),
      );
      const collapsed = [
        ...document.querySelectorAll<HTMLElement>('[data-keytip-scope="body"] > [data-collapsed="true"]'),
      ].map((g) => g.dataset['group']);
      expect(collapsed).toEqual(['editing']);
      // a aba não cabe como desenhada: as cópias das etapas 1 e 2 foram montadas para medir
      const deep = document.querySelectorAll('[data-keytip-scope="measure"] [data-measure$=":2"]');
      expect(deep.length).toBe(RIBBON_TABS[0]!.groups.length);
      expect(
        document.querySelector('[data-keytip-scope="body"] > [data-group="clipboard"]')?.getAttribute('data-stage'),
      ).toBe('2');
      // o botão do grupo recolhido tem o ícone do grupo
      expect(screen.getByRole('button', { name: 'Edição (grupo)' }).querySelector('svg')).toBeTruthy();
      altTap();
      press('c');
      await waitFor(() => expect(tipOf('group:editing')).toBe('ZE'));
      typeTip('ZE');
      expect(store.getState().view.ext['ribbon.openGroup']).toBe('editing');
      await waitFor(() => expect(document.querySelector('[data-keytip-scope="group:editing"]')).toBeTruthy());
      await waitFor(() => expect(tipOf('command:view.selectionPane')).toBeTruthy());
      press('Escape');
      expect(store.getState().view.ext['ribbon.openGroup']).toBeUndefined();
      expect(store.getState().view.ext['keyTips']).toMatchObject({ level: 'tab' });
      // de novo, e agora o Painel de Seleção pelo grupo recolhido
      typeTip('ZE');
      await waitFor(() => expect(tipOf('command:view.selectionPane')).toBeTruthy());
      typeTip(tipOf('command:view.selectionPane')!);
      expect(store.getState().view.taskPane).toBe('selection');
      expect(store.getState().view.keyTips).toBe(false);
    } finally {
      layout.restore();
    }
  });
});

describe('grupo recolhido e faixa recolhida: abrem e FECHAM como no Office', () => {
  it('grupo RECOLHIDO aberto fecha depois de um comando de dentro dele e quando deixa de estar recolhido', async () => {
    let width = 1500;
    const layout = fakeRibbonLayout(() => width);
    try {
      const store = await openFixture();
      await waitFor(() => expect(groupCollapsed('editing')).toBe(true));
      const trigger = (): HTMLElement => screen.getByRole('button', { name: 'Edição (grupo)' });
      const surface = (): Element | null => document.querySelector('[data-keytip-scope="group:editing"]');
      act(() => void fireEvent.click(trigger()));
      await waitFor(() => expect(surface()).toBeTruthy());
      expect(store.getState().view.ext[OPEN_GROUP_EXT]).toBe('editing');
      // clique (ou toque) num COMANDO de dentro: roda e o grupo fecha (antes ficava aberto)
      act(() => void fireEvent.click(surface()!.querySelector('[data-command="view.selectionPane"]')!));
      expect(store.getState().view.taskPane).toBe('selection');
      expect(store.getState().view.ext[OPEN_GROUP_EXT]).toBeUndefined();
      await waitFor(() => expect(surface()).toBeNull());
      // aberto de novo, a janela ALARGA (nada recolhe): fecha; estreita de novo: NÃO reabre sozinho
      act(() => void fireEvent.click(trigger()));
      await waitFor(() => expect(surface()).toBeTruthy());
      width = 3000;
      layout.resize();
      await waitFor(() => expect(groupCollapsed('editing')).toBe(false));
      expect(store.getState().view.ext[OPEN_GROUP_EXT]).toBeUndefined();
      width = 1500;
      layout.resize();
      await waitFor(() => expect(groupCollapsed('editing')).toBe(true));
      expect(store.getState().view.ext[OPEN_GROUP_EXT]).toBeUndefined();
      expect(surface()).toBeNull();
      // pelas KeyTips: grupo aberto ("ZE") e a janela alarga → as letras voltam ao nível da aba
      altTap();
      press('c');
      await waitFor(() => expect(tipOf('group:editing')).toBe('ZE'));
      typeTip('ZE');
      expect(store.getState().view.ext[OPEN_GROUP_EXT]).toBe('editing');
      width = 3000;
      layout.resize();
      await waitFor(() => expect(groupCollapsed('editing')).toBe(false));
      expect(store.getState().view.ext[OPEN_GROUP_EXT]).toBeUndefined();
      expect(store.getState().view.ext['keyTips']).toMatchObject({ level: 'tab' });
      press('Escape');
      press('Escape');
      expect(store.getState().view.keyTips).toBe(false);
    } finally {
      layout.restore();
    }
  });

  it('faixa RECOLHIDA: clicar numa aba mostra a aba POR CIMA (espiada) sem desrecolher; comando, clique fora, a mesma aba ou Esc fecham', async () => {
    localStorage.setItem('novelo.editor.prefs', JSON.stringify({ ribbonCollapsed: true }));
    const store = await openFixture();
    const toolbar = (): HTMLElement | null => screen.queryByRole('toolbar', { name: /Faixa de opções/ });
    await waitFor(() => expect(toolbar()).toBeNull());
    const ribbon = screen.getByTestId('ribbon');
    const tab = (name: string): HTMLElement => screen.getByRole('tab', { name });
    const stored = (): unknown => JSON.parse(localStorage.getItem('novelo.editor.prefs')!).ribbonCollapsed;
    // clique numa aba: ela aparece por cima; a faixa continua recolhida (e a preferência também)
    act(() => void fireEvent.click(tab('Inserir')));
    expect(toolbar()?.getAttribute('aria-label')).toBe('Faixa de opções: Inserir');
    expect(ribbon.getAttribute('data-overlay')).toBe('true');
    expect(store.getState().view.ribbonCollapsed).toBe(true);
    expect(stored()).toBe(true);
    // um comando de dentro roda e a espiada fecha (a faixa continua recolhida)
    const slides = slideCount(store);
    act(() => void fireEvent.click(within(toolbar()!).getByRole('button', { name: 'Novo Slide' })));
    expect(slideCount(store)).toBe(slides + 1);
    expect(toolbar()).toBeNull();
    expect(store.getState().view.ext[PEEK_EXT]).toBeUndefined();
    expect(store.getState().view.ribbonCollapsed).toBe(true);
    // clique/toque DENTRO da faixa não fecha; FORA (o palco) fecha
    act(() => void fireEvent.click(tab('Página Inicial')));
    expect(toolbar()).toBeTruthy();
    pointerTap(toolbar()!);
    expect(toolbar()).toBeTruthy();
    pointerTap(screen.getByTestId('slide-canvas'));
    expect(toolbar()).toBeNull();
    // a MESMA aba de novo fecha; Esc fecha
    act(() => void fireEvent.click(tab('Página Inicial')));
    act(() => void fireEvent.click(tab('Página Inicial')));
    expect(toolbar()).toBeNull();
    act(() => void fireEvent.click(tab('Página Inicial')));
    act(() => void fireEvent.keyDown(toolbar()!, { key: 'Escape' }));
    expect(toolbar()).toBeNull();
    // KeyTips com a faixa recolhida: a aba também vem POR CIMA (o palco não pula) e some com o Esc
    altTap();
    press('c');
    expect(toolbar()).toBeTruthy();
    expect(ribbon.getAttribute('data-overlay')).toBe('true');
    press('Escape');
    press('Escape');
    expect(toolbar()).toBeNull();
    // a Pesquisar achando um CONTROLE real: a aba dele aparece por cima, sem desrecolher
    const size = CONTROLS.get('font.size');
    if (size?.component && !size.pending) {
      act(() => store.getState().setView({ ribbonTab: 'view' }));
      const input = screen.getByRole('combobox', { name: 'Pesquisar comandos' });
      act(() => {
        fireEvent.focus(input);
        fireEvent.change(input, { target: { value: 'tamanho da fonte' } });
      });
      const opt = within(await screen.findByRole('listbox', { name: 'Resultados da pesquisa' }))
        .getAllByRole('option')
        .find((o) => o.getAttribute('data-search-result') === 'control:font.size')!;
      act(() => void fireEvent.click(opt));
      expect(store.getState().view.ribbonTab).toBe('home');
      expect(toolbar()).toBeTruthy();
      expect(store.getState().view.ribbonCollapsed).toBe(true);
      pointerTap(screen.getByTestId('slide-canvas'));
      expect(toolbar()).toBeNull();
      // KeyTip de um CONTROLE com a faixa recolhida: as letras somem e a aba FICA por cima (espiada)
      // com o controle — antes ela sumia junto com as letras
      altTap();
      press('c');
      await waitFor(() => expect(tipOf('control:font.size')).toBeTruthy());
      typeTip(tipOf('control:font.size')!);
      expect(store.getState().view.keyTips).toBe(false);
      expect(store.getState().view.ext[PEEK_EXT]).toBe(true);
      expect(toolbar()).toBeTruthy();
      pointerTap(screen.getByTestId('slide-canvas'));
      expect(toolbar()).toBeNull();
    }
    // duplo clique numa aba desrecolhe DE VEZ (e guarda); Ctrl+F1 recolhe sem espiada velha
    act(() => void fireEvent.doubleClick(tab('Inserir')));
    expect(store.getState().view.ribbonCollapsed).toBe(false);
    expect(ribbon.getAttribute('data-overlay')).toBeNull();
    expect(stored()).toBe(false);
    press('F1', { ctrlKey: true });
    expect(store.getState().view.ribbonCollapsed).toBe(true);
    expect(toolbar()).toBeNull();
  });
});

describe('menus de contexto', () => {
  it('botão direito numa miniatura: seleciona o slide, mostra os itens (atalho, esmaecidos), roda', async () => {
    const store = await openFixture();
    const option = await screen.findByRole('option', { name: 'Slide 2' });
    act(() => void fireEvent.contextMenu(option, { clientX: 40, clientY: 200 }));
    expect(store.getState().selection.slide).toBe('demo.s257');
    const menu = await screen.findByTestId('context-menu-thumbnails');
    const items = within(menu).getAllByRole('menuitem');
    // os itens contribuídos (`*.menu.ts`), na ordem, com um separador entre grupos; um item `hideWhenDisabled`
    // desabilitado SOME (os do slide vinculado — V02, F5 — num projeto sem vínculo)
    const env = { store, source: null, assets: null };
    const expected = menuItems('thumbnails').filter((i) => {
      const c = REG.get(i.command);
      return !!c && !(i.hideWhenDisabled && c.enabled && !c.enabled(env));
    });
    expect(items.map((i) => i.getAttribute('data-command'))).toEqual(expected.map((i) => i.command));
    expect(menu.querySelectorAll('.fui-MenuDivider')).toHaveLength(new Set(expected.map((i) => i.group)).size - 1);
    const planned = items.find((i) => isPending(i.getAttribute('data-command')!));
    if (planned) {
      expect(planned.getAttribute('aria-disabled')).toBe('true');
      expect(planned.textContent).toContain('em breve');
    }
    const dup = items.find((i) => i.getAttribute('data-command') === 'slide.duplicate')!;
    expect(dup.textContent).toContain('Ctrl+D');
    act(() => void fireEvent.click(dup));
    expect(slideCount(store)).toBe(5);
    await waitFor(() => expect(screen.queryByTestId('context-menu-thumbnails')).toBeNull());
  });

  it('campo de texto (Anotações) fica com o menu do navegador', async () => {
    await openFixture();
    const notes = screen.getByRole('textbox', { name: 'Anotações' });
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => void notes.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(false);
    expect(document.querySelector('[data-context-menu]')).toBeNull();
  });
});

describe('Pesquisar comandos (lista suspensa)', () => {
  it('lista comandos com lugar e atalho; Enter roda o 1º habilitado; planejado esmaecido não roda', async () => {
    const store = await openFixture();
    const input = screen.getByRole('combobox', { name: 'Pesquisar comandos' });
    act(() => {
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: 'novo sl' } });
    });
    const list = await screen.findByRole('listbox', { name: 'Resultados da pesquisa' });
    const first = within(list).getAllByRole('option')[0]!;
    expect(first.textContent).toContain('Novo Slide');
    expect(first.textContent).toContain('Página Inicial › Slides');
    expect(first.textContent).toContain('Ctrl+M');
    act(() => void fireEvent.keyDown(input, { key: 'Enter' }));
    expect(slideCount(store)).toBe(5);
    expect((input as HTMLInputElement).value).toBe('');
    // planejado: aparece com "em breve", desabilitado; escolhido, não roda e avisa. F6 (L10, W13 onda 2): os ÚLTIMOS
    // planejados (Desenvolvedor › Código, `dev.*`) foram entregues — sem planejado no registro do app, esta metade só
    // roda quando houver um de novo (o `pendingNote` continua coberto em test/commands-ui.test.ts)
    const planned = REG.all().find((c) => c.pending && c.label.length > 8);
    if (!planned) return;
    act(() => {
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: planned.label } });
    });
    const options = within(await screen.findByRole('listbox', { name: 'Resultados da pesquisa' })).getAllByRole(
      'option',
    );
    const k = options.findIndex((o) => o.getAttribute('data-search-result') === `command:${planned.id}`);
    expect(k).toBeGreaterThanOrEqual(0);
    const opt = options[k]!;
    expect(opt.getAttribute('aria-disabled')).toBe('true');
    expect(opt.textContent).toContain(`${planned.label} (em breve`);
    for (let i = 0; i <= k; i++) act(() => void fireEvent.keyDown(input, { key: 'ArrowDown' }));
    expect(input.getAttribute('aria-activedescendant')).toBe(opt.id);
    act(() => void fireEvent.keyDown(input, { key: 'Enter' }));
    expect(slideCount(store)).toBe(5);
    expect(store.getState().messages.at(-1)?.text).toMatch(
      new RegExp(`^${planned.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: em breve`),
    );
    act(() => void fireEvent.keyDown(input, { key: 'Escape' }));
    expect(screen.queryByRole('listbox', { name: 'Resultados da pesquisa' })).toBeNull();
  });

  it('CONTROLE: abre a aba dele; Alt+G (perfil pt) põe o foco na pesquisa', async () => {
    const store = await openFixture();
    act(() => store.getState().setView({ ribbonTab: 'view' }));
    const input = screen.getByRole('combobox', { name: 'Pesquisar comandos' });
    act(() => {
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: 'tamanho da fonte' } });
    });
    const opt = within(await screen.findByRole('listbox', { name: 'Resultados da pesquisa' }))
      .getAllByRole('option')
      .find((o) => o.getAttribute('data-search-result') === 'control:font.size')!;
    expect(opt).toBeTruthy();
    expect(opt.textContent).toContain('Página Inicial › Fonte');
    expect(opt.getAttribute('aria-disabled')).toBe(CONTROLS.get('font.size')?.pending ? 'true' : 'false');
    if (!CONTROLS.get('font.size')?.pending) {
      // controle real: a aba dele abre (estava em Exibir)
      act(() => void fireEvent.click(opt));
      expect(store.getState().view.ribbonTab).toBe('home');
    }
    act(() => void fireEvent.keyDown(input, { key: 'Escape' }));
    act(() => void fireEvent.blur(input));
    press('g', { altKey: true });
    expect(document.activeElement).toBe(input);
  });
});

describe('Arquivo › Opções', () => {
  it('perfil de teclado, guia Desenvolvedor e unidades: OK aplica e guarda; Cancelar descarta; é modal', async () => {
    const store = await openFixture();
    act(() => store.getState().setViewExt(OPTIONS_EXT, true));
    const dialog = await screen.findByTestId('options-dialog');
    expect(store.getState().view.modals.some((m) => m.startsWith('options#'))).toBe(true);
    // modal: Ctrl+D não mexe no documento por trás
    press('d', { ctrlKey: true });
    expect(slideCount(store)).toBe(4);
    act(
      () =>
        void fireEvent.click(
          within(dialog).getByRole('radio', { name: 'Atalhos do PowerPoint em inglês', hidden: true }),
        ),
    );
    act(() => void fireEvent.click(within(dialog).getByRole('checkbox', { name: /Desenvolvedor/, hidden: true })));
    act(() => void fireEvent.click(within(dialog).getByRole('radio', { name: 'Polegadas', hidden: true })));
    act(() => void fireEvent.click(within(dialog).getByRole('button', { name: 'OK', hidden: true })));
    expect(store.getState().view.keyboardProfile).toBe('en');
    expect(store.getState().view.developer).toBe(true);
    expect(store.getState().view.ext['units']).toBe('in');
    expect(localStorage.getItem('novelo.editor.keyboardProfile')).toBe('en');
    expect(JSON.parse(localStorage.getItem('novelo.editor.prefs')!)).toMatchObject({ developer: true, units: 'in' });
    await waitFor(() => expect(screen.queryByTestId('options-dialog')).toBeNull());
    expect(store.getState().view.modals).toEqual([]);
    expect(screen.getByRole('tab', { name: 'Desenvolvedor' })).toBeTruthy();
    // a DICA da faixa já mostra o atalho do perfil novo (Negrito = Ctrl+B no inglês, não Ctrl+N)
    act(() => store.getState().setView({ ribbonTab: 'home' }));
    const bold = screen.getAllByRole('button', { name: 'Negrito' })[0]!;
    act(() => void fireEvent.pointerEnter(bold));
    act(() => void fireEvent.mouseEnter(bold));
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toContain('Negrito (Ctrl+B)'));
    act(() => void fireEvent.pointerLeave(bold));
    act(() => void fireEvent.mouseLeave(bold));
    // Cancelar descarta
    act(() => store.getState().setViewExt(OPTIONS_EXT, true));
    const again = await screen.findByTestId('options-dialog');
    act(
      () =>
        void fireEvent.click(
          within(again).getByRole('radio', { name: 'Atalhos do PowerPoint em português', hidden: true }),
        ),
    );
    act(() => void fireEvent.click(within(again).getByRole('button', { name: 'Cancelar', hidden: true })));
    expect(store.getState().view.keyboardProfile).toBe('en');
  });

  it('seções de OUTRAS tarefas (`OPTION_SECTIONS`): o OK chama o que registraram; Cancelar e Esc não', async () => {
    const calls: string[] = [];
    // as três formas de registrar: num efeito, num efeito de LAYOUT e durante a renderização (a
    // MESMA função a cada renderização não duplica)
    function EffectSection({ onCommit }: OptionSectionProps) {
      useEffect(() => onCommit(() => void calls.push('efeito')), [onCommit]);
      return <span>seção efeito</span>;
    }
    function LayoutSection({ onCommit }: OptionSectionProps) {
      useLayoutEffect(() => onCommit(() => void calls.push('layout')), [onCommit]);
      return <span>seção layout</span>;
    }
    const inRender = (): void => void calls.push('render');
    function RenderSection({ onCommit }: OptionSectionProps) {
      onCommit(inRender);
      return <span>seção render</span>;
    }
    const sections = [
      { id: 'test.effect', title: 'Efeito', order: 1, component: EffectSection },
      { id: 'test.layout', title: 'Layout', order: 2, component: LayoutSection },
      { id: 'test.render', title: 'Renderização', order: 3, component: RenderSection },
    ];
    // a janela de verdade (a do registro de sobreposições), com as seções do teste
    expect(OVERLAYS.find((o) => o.id === 'options')?.component).toBe(OptionsDialog);
    const { store } = fixtureStore();
    render(
      <FluentProvider>
        <EditorEnvProvider env={{ store, source: null, assets: null }}>
          <OptionsDialog sections={sections} />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const open = async (): Promise<HTMLElement> => {
      act(() => store.getState().setViewExt(OPTIONS_EXT, true));
      const dialog = await screen.findByTestId('options-dialog');
      expect(within(dialog).getByText('seção efeito')).toBeTruthy();
      return dialog;
    };
    const closed = () => waitFor(() => expect(screen.queryByTestId('options-dialog')).toBeNull());
    const ok = async (): Promise<void> => {
      const dialog = await open();
      calls.length = 0;
      act(() => void fireEvent.click(within(dialog).getByRole('button', { name: 'OK', hidden: true })));
      await closed();
    };
    // 1ª abertura e as seguintes: cada seção UMA vez (antes: nenhuma — a abertura limpava a lista
    // DEPOIS de as seções, filhas, registrarem)
    await ok();
    expect([...calls].sort()).toEqual(['efeito', 'layout', 'render']);
    await ok();
    expect([...calls].sort()).toEqual(['efeito', 'layout', 'render']);
    // Cancelar e Esc descartam: nada chamado — nem no OK seguinte sobra registro velho
    let dialog = await open();
    calls.length = 0;
    act(() => void fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar', hidden: true })));
    await closed();
    dialog = await open();
    act(() => void fireEvent.keyDown(dialog, { key: 'Escape' }));
    await closed();
    expect(calls).toEqual([]);
    expect(store.getState().view.modals).toEqual([]);
    await ok();
    expect([...calls].sort()).toEqual(['efeito', 'layout', 'render']);
  });
});

describe('desempenho da janela: seletores estáveis', () => {
  it('trocar de slide (clique, PageDown), zoom, foco e digitar nas Anotações re-renderizam a faixa ≤ 1 vez', async () => {
    const store = await openFixture();
    const option = await screen.findByRole('option', { name: 'Slide 2' });
    let before = ribbonRenders.count;
    act(() => void fireEvent.click(option));
    expect(store.getState().selection.slide).toBe('demo.s257');
    expect(ribbonRenders.count - before).toBeLessThanOrEqual(1);
    before = ribbonRenders.count;
    press('PageDown');
    expect(store.getState().selection.slide).not.toBe('demo.s257');
    expect(ribbonRenders.count - before).toBeLessThanOrEqual(1);
    before = ribbonRenders.count;
    act(() => store.getState().setView({ effectiveZoom: 0.5, focus: 'canvas' }));
    act(() => store.getState().setView({ focus: 'slides' }));
    act(() => void fireEvent.change(screen.getByRole('textbox', { name: 'Anotações' }), { target: { value: 'oi' } }));
    expect(ribbonRenders.count - before).toBe(0);
    // mas o botão muda quando precisa: Ocultar Slide troca de estado redesenhando SÓ o botão (cada
    // botão assina o próprio estado) — a faixa não redesenha
    const hide = (): HTMLElement => screen.getAllByRole('button', { name: 'Ocultar Slide' })[0]!;
    const was = hide().getAttribute('aria-pressed');
    before = ribbonRenders.count;
    act(() => void fireEvent.click(hide()));
    await waitFor(() => expect(hide().getAttribute('aria-pressed')).toBe(was === 'true' ? 'false' : 'true'));
    expect(ribbonRenders.count - before).toBe(0);
    // ...nem quando o App redesenha (a 1ª edição pôs o "•" no título): a janela é memorizada
    await waitFor(() => expect(document.title).toMatch(/•/));
    // abrir um painel (Alt+F10) e as KeyTips (Alt) também não redesenham a faixa; o botão do painel
    // (na Edição) acompanha
    const pane = (): HTMLElement => screen.getAllByRole('button', { name: 'Painel de Seleção' })[0]!;
    before = ribbonRenders.count;
    press('F10', { altKey: true });
    expect(store.getState().view.taskPane).toBe('selection');
    await waitFor(() => expect(pane().getAttribute('aria-pressed')).toBe('true'));
    altTap();
    expect(store.getState().view.keyTips).toBe(true);
    press('Escape');
    expect(ribbonRenders.count - before).toBe(0);
    // cópias de MEDIDA da faixa adaptativa: a aba cabe (happy-dom não mede: largura 0) → só as da
    // etapa 0; as das etapas 1–3 só quando não cabe (teste do grupo recolhido)
    const measure = document.querySelector('[data-keytip-scope="measure"]')!;
    expect(measure.querySelectorAll('[data-measure$=":0"]').length).toBe(RIBBON_TABS[0]!.groups.length);
    expect(measure.querySelectorAll('[data-measure$=":1"], [data-measure$=":2"], [data-measure$=":3"]').length).toBe(0);
  });

  it('cópias de MEDIDA não assinam o store: um controle REAL redesenha só onde aparece', async () => {
    const { store } = fixtureStore();
    // um controle rico da Página Inicial vira "real" e assina a visão INTEIRA (o pior caso: no Edge,
    // Fonte/Parágrafo/Girar redesenhavam também nas cópias a cada mudança do estado de visão)
    const id = RIBBON_TABS[0]!.groups.flatMap((g) => g.items).flatMap((i) => ('control' in i ? [i.control] : []))[0]!;
    let renders = 0;
    function Probe({ env }: RibbonControlProps) {
      renders++;
      useEditor((s) => s.selection);
      const zoom = useEditor((s) => s.view).zoom;
      return <span data-probe={String(zoom)} data-env-zoom={String(env.store.getState().view.zoom)} />;
    }
    const controls = new RibbonControlRegistry().register(...PLANNED_CONTROLS, {
      id,
      label: 'Sonda',
      kind: 'custom',
      component: Probe,
    });
    render(
      <FluentProvider>
        <EditorEnvProvider env={{ store, source: null, assets: null }}>
          <Ribbon registry={REG} controls={controls} onFile={() => undefined} />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const measure = (): Element => document.querySelector('[data-keytip-scope="measure"]')!;
    const visible = (): Element => [...document.querySelectorAll('[data-probe]')].find((p) => !measure().contains(p))!;
    const copy = (): Element => measure().querySelector('[data-probe]')!;
    await waitFor(() => expect(document.querySelectorAll('[data-probe]')).toHaveLength(2)); // visível + etapa 0
    expect(copy()).toBeTruthy();
    const before = renders;
    act(() => store.getState().setViewExt('sonda', 1));
    act(() => store.getState().setView({ zoom: 2 }));
    act(() => store.getState().select({ slide: 'demo.s257' }));
    // uma renderização por mudança, SÓ a visível (antes: 2 por mudança — a cópia também)
    expect(renders - before).toBe(3);
    expect(visible().getAttribute('data-probe')).toBe('2');
    expect(visible().getAttribute('data-env-zoom')).toBe('2');
    // a cópia é a foto de quando a aba foi montada…
    expect(copy().getAttribute('data-probe')).toBe('fit');
    expect(copy().getAttribute('data-env-zoom')).toBe('fit');
    // …e se renova ao trocar de aba (o estado de agora)
    act(() => store.getState().setView({ ribbonTab: 'view' }));
    act(() => store.getState().setView({ ribbonTab: 'home' }));
    await waitFor(() => expect(copy().getAttribute('data-probe')).toBe('2'));
    expect(copy().getAttribute('data-env-zoom')).toBe('2');
  });

  it('a foto das cópias de MEDIDA se renova a cada ABERTURA: termina no projeto novo inteiro', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    const openOpts = { confirm: false, journal: null, lock: false } as const;
    await act(async () => void (await openProjectInto(store, fixtureSource(), openOpts)));
    const id = RIBBON_TABS[0]!.groups.flatMap((g) => g.items).flatMap((i) => ('control' in i ? [i.control] : []))[0]!;
    // o documento que cada cópia do controle real recebe (a foto, nas cópias de medida)
    const seen = new Map<Element, unknown>();
    function Probe({ env }: RibbonControlProps) {
      const doc = env.store.getState().doc;
      return (
        <span
          ref={(el) => void (el && seen.set(el, doc))}
          data-probe={doc?.project.title ?? ''}
          data-loaded={String(Object.keys(doc?.slides ?? {}).length)}
        />
      );
    }
    const controls = new RibbonControlRegistry().register(...PLANNED_CONTROLS, {
      id,
      label: 'Sonda',
      kind: 'custom',
      component: Probe,
    });
    render(
      <FluentProvider>
        <EditorEnvProvider env={{ store, source: null, assets: null }}>
          <Ribbon registry={REG} controls={controls} onFile={() => undefined} />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const copy = (): Element => document.querySelector('[data-keytip-scope="measure"] [data-probe]')!;
    await waitFor(() => expect(copy()).toBeTruthy());
    const docA = store.getState().doc!;
    expect(seen.get(copy())).toBe(docA);
    // outro projeto (a fixture com outro título), pelo MESMO caminho da janela
    const files = fixtureFiles();
    files['project.json'] = JSON.stringify({ ...JSON.parse(files['project.json']!), title: 'Projeto B' });
    const sourceB = createMemorySource({ key: 'b', label: 'B (teste)', files });
    await act(async () => void (await openProjectInto(store, sourceB, openOpts)));
    const docB = store.getState().doc!;
    expect(docB.project.title).toBe('Projeto B');
    // a foto é o documento NOVO inteiro (seções carregadas) — nem o anterior, nem o vazio da abertura
    await waitFor(() => expect(copy().getAttribute('data-probe')).toBe('Projeto B'));
    expect(copy().getAttribute('data-loaded')).toBe(String(Object.keys(docB.slides).length));
    expect(Object.keys(docB.slides).length).toBeGreaterThan(0);
    expect(seen.get(copy())).toBe(docB);
  });
});

describe('JSON do Objeto, barra de status, faixa recolhida e abas contextuais', () => {
  it('JSON do Objeto (Desenvolvedor): somente leitura, do objeto selecionado ou do slide', async () => {
    const store = await openFixture();
    act(() => store.getState().setView({ developer: true }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Desenvolvedor' }));
    fireEvent.click(screen.getByRole('button', { name: 'JSON do Objeto' }));
    const pane = await screen.findByTestId('inspector-pane');
    expect(pane.textContent).toContain('Slide demo.s256');
    expect(pane.textContent).not.toContain('"objects"');
    act(() => store.getState().select({ objects: ['demo.s256/3'] }));
    await waitFor(() => expect(screen.getByTestId('inspector-pane').textContent).toContain('"id": "demo.s256/3"'));
    expect(within(screen.getByTestId('inspector-pane')).queryByRole('textbox')).toBeNull();
  });

  it('barra de status: "N avisos" leva ao Verificar; ▶ apresenta do slide atual; dica de teclado dispensável', async () => {
    const store = await openFixture();
    act(() => setWarnings(store, { count: 3, source: 'open' }));
    const warn = await screen.findByTestId('status-warnings');
    expect(warn.textContent).toBe('3 avisos');
    fireEvent.click(warn);
    if (isPending('game.verify')) expect(store.getState().messages.at(-1)?.text).toMatch(/^Verificar Jogo: em breve/);
    fireEvent.click(screen.getByTestId('status-play'));
    if (isPending('show.fromCurrent')) {
      expect(store.getState().messages.at(-1)?.text).toMatch(/^Do Slide Atual: em breve/);
    }
    // aba comum (não `--app`): Ctrl+N/Ctrl+T não chegam — UMA dica, dispensável e lembrada
    const hint = screen.getByTestId('browser-keys-hint');
    expect(hint.textContent).toContain('Ctrl+N e Ctrl+T');
    fireEvent.click(within(hint).getByRole('button', { name: 'Dispensar a dica de teclado' }));
    expect(screen.queryByTestId('browser-keys-hint')).toBeNull();
    expect(JSON.parse(localStorage.getItem('novelo.editor.prefs')!).dismissed).toEqual(['browser-keys']);
  });

  it('faixa recolhida (Ctrl+F1) é lembrada; duplo clique numa aba alterna; aba contextual colorida', async () => {
    localStorage.setItem('novelo.editor.prefs', JSON.stringify({ ribbonCollapsed: true }));
    const store = await openFixture();
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: /Faixa de opções/ })).toBeNull());
    press('F1', { ctrlKey: true });
    expect(screen.getByRole('toolbar', { name: 'Faixa de opções: Página Inicial' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('novelo.editor.prefs')!).ribbonCollapsed).toBe(false);
    fireEvent.doubleClick(screen.getByRole('tab', { name: 'Exibir' }));
    expect(store.getState().view.ribbonCollapsed).toBe(true);
    act(() => store.getState().select({ objects: ['demo.s256/3'] }));
    const tab = await screen.findByRole('tab', { name: 'Formato da Forma' });
    expect(tab.getAttribute('data-contextual')).toBe('true');
    expect(tab.getAttribute('style')).toMatch(/color/);
  });
});

describe('pedidos de outras tarefas: botão da mensagem (E01) e abridor da janela (E02)', () => {
  it('mensagem com AÇÃO: o botão roda o comando (uma entrada, desfazível) e fecha a mensagem', async () => {
    const store = await openFixture();
    const slide = 'demo.s257';
    act(() =>
      store.getState().notify('warning', 'Aviso com ação', {
        label: 'Ocultar este slide',
        command: setSlidesHidden as DocCommand<never>,
        args: { ids: [slide], hidden: true },
      }),
    );
    const btn = await screen.findByTestId('message-action');
    expect(btn.textContent).toBe('Ocultar este slide');
    const entries = store.getState().history.past.length;
    fireEvent.click(btn);
    expect(store.getState().doc!.slides[slide]!.hidden).toBe(true);
    expect(store.getState().history.past.length).toBe(entries + 1);
    expect(store.getState().messages.some((m) => m.text === 'Aviso com ação')).toBe(false);
    await waitFor(() => expect(screen.queryByTestId('message-action')).toBeNull());
    act(() => void store.getState().undo());
    expect(store.getState().doc!.slides[slide]!.hidden ?? false).toBe(false);
    // mensagem SEM ação: só o ✕
    act(() => store.getState().notify('info', 'Só texto'));
    await screen.findByText('Só texto');
    expect(screen.queryByTestId('message-action')).toBeNull();
  });

  it('`openInEditor` abre pela JANELA (abridor registrado): pergunta UMA vez, devolve o relatório, fonte trocável', async () => {
    const store = await openFixture();
    act(() => void fireEvent.keyDown(window, { key: 'd', ctrlKey: true })); // altera: 5 slides
    expect(slideCount(store)).toBe(5);
    const asked: string[] = [];
    const unguard = registerSwitchGuard(store, async (q) => {
      asked.push(q.reason);
      return true;
    });
    let report: Awaited<ReturnType<typeof openInEditor>> | undefined;
    await act(async () => {
      report = await openInEditor(store, null, fixtureSource(), { focusSlide: 'demo.s259' });
    });
    unguard();
    // caminho definitivo (o abridor da janela): relatório da abertura, não 'started'/'unavailable'
    expect(typeof report === 'object' && report.ok).toBe(true);
    expect(asked).toEqual(['abrir outro projeto']); // a janela NÃO pergunta de novo
    expect(slideCount(store)).toBe(4);
    expect(store.getState().isDirty()).toBe(false);
    expect(store.getState().selection.slide).toBe('demo.s259');
    expect(isSwitchable(sessionOf(store).source)).toBe(true);
    await screen.findByTestId('editor-shell');
    // "Cancelar" na pergunta: nada muda
    act(() => void fireEvent.keyDown(window, { key: 'd', ctrlKey: true }));
    const unguard2 = registerSwitchGuard(store, async () => false);
    await act(async () => {
      report = await openInEditor(store, null, fixtureSource());
    });
    unguard2();
    expect(report).toBe('cancelled');
    expect(slideCount(store)).toBe(5);
  });

  it('trocar de projeto pela janela DESCARTA a fonte anterior (reabrir a mesma não); fechar também', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    const disposed: string[] = [];
    const source = (name: string) => Object.assign(fixtureSource(), { dispose: () => void disposed.push(name) });
    let opened = 0;
    render(<App store={store} initial={{ source: source('A') }} fetcher={noProjects} onOpened={() => opened++} />);
    await waitFor(() => expect(opened).toBe(1));
    await screen.findByTestId('editor-shell');
    expect(disposed).toEqual([]);
    // Abrir pasta…/Recentes (E02) → o abridor da janela: a fonte A sai e é descartada
    let report: Awaited<ReturnType<typeof openInEditor>> | undefined;
    await act(async () => {
      report = await openInEditor(store, null, source('B'), { confirmed: true });
    });
    expect(typeof report === 'object' && report.ok).toBe(true);
    expect(disposed).toEqual(['A']);
    // reabrir a MESMA fonte (a trocável que a janela guarda): nada é descartado
    const current = sessionOf(store).source!;
    await act(async () => {
      report = await openInEditor(store, null, current, { confirmed: true });
    });
    expect(typeof report === 'object' && report.ok).toBe(true);
    expect(sessionOf(store).source).toBe(current);
    expect(disposed).toEqual(['A']);
    // Arquivo › Fechar: o projeto sai da janela e a fonte dele também
    await act(async () => void (await closeProject(store)));
    expect(store.getState().doc).toBeNull();
    expect(disposed).toEqual(['A', 'B']);
    await screen.findByTestId('start-screen');
  });
});
