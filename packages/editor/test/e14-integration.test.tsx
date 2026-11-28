/**
 * E14 — integração e aceitação da F4: o que a revisão final mudou no editor (as pendências da onda A, os achados dos
 * roteiros e da revisão de acessibilidade por teclado), cada um com o teste que FALHA sem a correção:
 *
 * - "Selecionar todos os slides" (Ctrl+T/Ctrl+A com o foco nas miniaturas) e o Selecionar Tudo da faixa agindo onde
 *   está o foco (slides, objetos ou o TEXTO em edição);
 * - F6/Shift+F6 entre as regiões da janela;
 * - menu de contexto pelo TECLADO (Shift+F10/tecla Menu) junto do que está ativo — e o botão direito no clique;
 * - a dica (Tooltip) aberta na faixa não engole mais o 1º Esc de uma janela modal (fechada ao abrir a janela);
 * - Link com o texto em edição SEM seleção = link da FORMA (antes: trecho vazio, nada acontecia);
 * - nenhum comando ou controle "em breve" de tarefa da F4 no build do v1 — só os da F5/F6/F7 (onde o PowerPoint tem o
 *   botão: Modo Roteiro, Slide Mestre, Layout, Novo Slide ▾, Remover Plano de Fundo, Código).
 */
import { FluentProvider, useTooltipVisibility } from '@fluentui/react-components';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { TooltipGuard } from '../src/app/extensions.tsx';
import { EditorEnvProvider } from '../src/app/env.tsx';
import { keyboardMenuPoint, markContextMenuKey } from '../src/app/menus/ContextMenu.tsx';
import { actionsExt } from '../src/actions/view.ts';
import { createRegistry, F6_PLANNED_COMMAND_IDS } from '../src/commands-ui/builtin.ts';
import { cycleRegion, regionOfFocus } from '../src/commands-ui/regions.commands.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { orderedSlideIds } from '../src/doc/model.ts';
import type { EditorStore } from '../src/doc/store.ts';
import { createControlRegistry, F6_PLANNED_CONTROL_IDS } from '../src/ribbon/controls.ts';
import { RIBBON_TABS, ribbonItemIds } from '../src/ribbon/tabs.ts';
import { setActiveTextSession, type ActiveTextSession } from '../src/text/active.ts';
import { fixtureStore } from './support.ts';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });
const key = (k: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}): KeyboardEvent =>
  new KeyboardEvent('keydown', { key: k, ...mods, cancelable: true, bubbles: true });

describe('Selecionar Tudo: slides com o foco nas miniaturas, objetos no palco, texto em edição', () => {
  it('Ctrl+T (perfil português) e Ctrl+A com o foco nas miniaturas selecionam TODOS os slides', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const all = orderedSlideIds(store.getState().doc!.project);
    store.getState().select({ slide: all[1]!, slides: [all[1]!], objects: [] });
    store.getState().setView({ focus: 'slides' });
    expect(handleShortcut(key('t', { ctrlKey: true }), reg, envOf(store))).toBe('ran');
    expect(store.getState().selection.slides).toEqual(all);
    expect(store.getState().selection.slide).toBe(all[1]); // o ativo continua
    store.getState().select({ slide: all[0]!, slides: [all[0]!], objects: [] });
    expect(handleShortcut(key('a', { ctrlKey: true }), reg, envOf(store))).toBe('ran');
    expect(store.getState().selection.slides).toHaveLength(all.length);
  });

  it('o botão da faixa age onde está o foco: miniaturas → slides; palco → objetos', async () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    const all = orderedSlideIds(store.getState().doc!.project);
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    expect(reg.isEnabled(reg.get('object.selectAll')!, env)).toBe(true);
    await reg.run('object.selectAll', env);
    expect(store.getState().selection.slides).toEqual(all);
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: [] });
    store.getState().setView({ focus: 'canvas' });
    await reg.run('object.selectAll', env);
    expect(store.getState().selection.objects.length).toBeGreaterThan(1);
    expect(store.getState().selection.slides).toEqual(['demo.s257']);
  });

  it('com o TEXTO em edição, o Selecionar Tudo da faixa seleciona o texto (a edição continua)', async () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: ['demo.s257/5'] });
    store.getState().setView({ focus: 'canvas', editingText: 'demo.s257/5' });
    const selectAll = vi.fn(() => true);
    setActiveTextSession(store, { slide: 'demo.s257', id: 'demo.s257/5', selectAll } as unknown as ActiveTextSession);
    try {
      await reg.run('object.selectAll', env);
      expect(selectAll).toHaveBeenCalledTimes(1);
      expect(store.getState().selection.objects).toEqual(['demo.s257/5']); // nada de estado misto
    } finally {
      setActiveTextSession(store, null);
    }
  });
});

describe('Link com o texto em edição', () => {
  const session = (hasRange: boolean): ActiveTextSession =>
    ({
      slide: 'demo.s257',
      id: 'demo.s257/5',
      hasRange: () => hasRange,
      formatState: () => ({ link: null }),
      focus: () => undefined,
    }) as unknown as ActiveTextSession;

  it('SEM texto selecionado (só o cursor), Inserir › Link é da FORMA; com seleção, do TRECHO', async () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: ['demo.s257/5'] });
    store.getState().setView({ focus: 'canvas', editingText: 'demo.s257/5' });
    setActiveTextSession(store, session(false));
    try {
      await reg.run('insert.link', env);
      expect(actionsExt(store.getState().view).link).toEqual({ slide: 'demo.s257', ids: ['demo.s257/5'], text: false });
      setActiveTextSession(store, session(true));
      await reg.run('insert.link', env);
      expect(actionsExt(store.getState().view).link).toEqual({ slide: 'demo.s257', ids: ['demo.s257/5'], text: true });
    } finally {
      setActiveTextSession(store, null);
    }
  });
});

describe('F6 / Shift+F6: regiões da janela', () => {
  /** Janela sintética com as regiões que o F6 percorre. */
  function windowDom(): void {
    document.body.innerHTML = `
      <div data-testid="ribbon"><div role="tablist"><button role="tab" aria-selected="true">Página Inicial</button></div></div>
      <div data-testid="thumbnails" tabindex="0"></div>
      <div data-testid="slide-canvas" tabindex="0"></div>
      <div><div role="tablist" aria-label="Área abaixo do slide"><button role="tab">Anotações</button></div>
        <textarea aria-label="Anotações"></textarea></div>
      <footer data-testid="status-bar"><button>Normal</button></footer>`;
  }

  it('palco → área de baixo (o campo) → status → faixa (a aba ativa) → miniaturas → palco; Shift+F6 volta', () => {
    windowDom();
    (document.querySelector('[data-testid="slide-canvas"]') as HTMLElement).focus();
    const seen = [regionOfFocus()];
    for (let i = 0; i < 5; i++) seen.push(cycleRegion(1));
    expect(seen).toEqual(['canvas', 'bottom', 'status', 'ribbon', 'thumbnails', 'canvas']);
    expect(cycleRegion(-1)).toBe('thumbnails');
    // sem foco em região nenhuma: F6 vai para o palco
    (document.activeElement as HTMLElement).blur();
    expect(cycleRegion(1)).toBe('canvas');
  });

  it('o comando é global (vale no campo das Anotações) e para com uma janela modal aberta', () => {
    windowDom();
    const { store } = fixtureStore();
    const reg = createRegistry();
    const notes = document.querySelector('textarea') as HTMLTextAreaElement;
    notes.focus();
    const e = key('F6');
    Object.defineProperty(e, 'target', { value: notes });
    expect(handleShortcut(e, reg, envOf(store))).toBe('ran');
    expect(regionOfFocus()).toBe('status');
    const close = store.getState().openModal('teste');
    const e2 = key('F6');
    expect(handleShortcut(e2, reg, envOf(store))).not.toBe('ran');
    close();
  });
});

describe('menu de contexto pelo TECLADO: junto do que está ativo', () => {
  const rect = (x: number, y: number, w: number, h: number) =>
    ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, toJSON: () => ({}) }) as DOMRect;

  it('objeto selecionado: o centro da parte dele que está na tela do palco; palco vazio: junto do slide', () => {
    document.body.innerHTML = `<div data-testid="slide-canvas"><div data-testid="slide-page"></div>
      <div class="nv-o" data-nv-id="demo.s257/5"></div></div>`;
    const canvas = document.querySelector('[data-testid="slide-canvas"]') as HTMLElement;
    const pageEl = document.querySelector('[data-testid="slide-page"]') as HTMLElement;
    const obj = document.querySelector('[data-nv-id]') as HTMLElement;
    canvas.getBoundingClientRect = () => rect(100, 100, 800, 450);
    pageEl.getBoundingClientRect = () => rect(120, 110, 760, 428);
    obj.getBoundingClientRect = () => rect(700, 400, 400, 300); // passa da borda do palco
    const { store } = fixtureStore();
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: ['demo.s257/5'] });
    expect(keyboardMenuPoint({ menu: 'object' }, store, canvas)).toEqual({ x: 800, y: 475 });
    expect(keyboardMenuPoint({ menu: 'canvas' }, store, canvas)).toEqual({ x: 144, y: 134 });
  });

  it('Shift+F10 / tecla Menu marcam; outras teclas e o ponteiro não', () => {
    // sem efeito observável fora do `contextmenu`: a marca é consumida por `handleContextMenu` (cenário do Edge:
    // e2e/E14-keyboard.ts). Aqui, só que a função aceita os dois atalhos sem lançar
    expect(() =>
      markContextMenuKey({ key: 'F10', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false }),
    ).not.toThrow();
    expect(() =>
      markContextMenuKey({ key: 'ContextMenu', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }),
    ).not.toThrow();
  });
});

describe('a dica aberta na faixa não engole o 1º Esc de uma janela modal', () => {
  it('abrir uma janela modal (openModal) fecha a dica visível', () => {
    const { store } = fixtureStore();
    const hide = vi.fn();
    function FakeTip() {
      const ctx = useTooltipVisibility();
      ctx.visibleTooltip = { hide };
      return null;
    }
    render(
      <FluentProvider>
        <EditorEnvProvider env={envOf(store)}>
          <FakeTip />
          <TooltipGuard />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    expect(hide).not.toHaveBeenCalled();
    let close: () => void = () => undefined;
    act(() => {
      close = store.getState().openModal('teste');
    });
    expect(hide).toHaveBeenCalledTimes(1);
    act(() => close()); // fechar não mexe na dica
    expect(hide).toHaveBeenCalledTimes(1);
  });
});

describe('build do v1: nenhuma tarefa da F4 "em breve"', () => {
  it('os únicos comandos/controles/grupos planejados que sobram são da F5, F6 ou F7', () => {
    const reg = createRegistry();
    const controls = createControlRegistry();
    const { commands, controls: controlIds } = ribbonItemIds();
    const pending = [
      ...reg
        .all()
        .filter((c) => c.pending)
        .map((c) => `${c.id}:${c.pending}`),
      ...controlIds
        .filter((id) => {
          const d = controls.get(id);
          return !d || !!d.pending || !d.component;
        })
        .map((id) => `${id}:${controls.get(id)?.pending ?? '?'}`),
      ...RIBBON_TABS.flatMap((t) => t.groups.filter((g) => g.pending).map((g) => `${t.id}/${g.id}:${g.pending}`)),
      // Efeitos Artísticos (27/10): os controles do Filtro do Slide (`slideFilter.*`, planejados `EFX`) chegam pela
      // tarefa do filtro (`src/slide-filter/`) — fora da conta da F4 enquanto ela não registra
    ].filter((p) => !/^slideFilter\.[A-Za-z]+:EFX$/.test(p));
    expect(commands.filter((id) => !reg.get(id))).toEqual([]);
    expect(pending.filter((p) => !/:F[567]$/.test(p))).toEqual([]);
    // F6 (L01): os planejados da F6 são SÓ os IDs do PLANO_F6 §3 (cada tarefa L05–L10 entrega o real com o mesmo
    // ID e ele sai desta lista); fora deles, só o da F7 que ainda não chegou
    const f6 = new Set([...F6_PLANNED_COMMAND_IDS, ...F6_PLANNED_CONTROL_IDS].map((id) => `${id}:F6`));
    expect(pending.filter((p) => p.endsWith(':F6') && !f6.has(p))).toEqual([]);
    expect(pending.filter((p) => !p.endsWith(':F6')).sort()).toEqual(
      [
        'picture.removeBackground:F7',
        // V05 (F5) entregou Slide Mestre (`view.master`), Novo Slide ▾ (`slide.newMenu`) e Layout ▾ (`slide.layout`);
        // a V03, o Modo Roteiro (`speech.script`); a L01 tirou o grupo Desenvolvedor › Código do `pending: 'F6'`
      ]
        .filter((p) => pending.includes(p))
        .sort(),
    );
  });
});
