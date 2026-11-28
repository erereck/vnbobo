// @vitest-environment happy-dom
/**
 * W17 (erick-07) — Slide Mestre: Ctrl+A seleciona TODOS os objetos do layout (fixture SINTÉTICA `vn`) e Shift+↑ move
 * todos juntos (antes o navegador selecionava o texto da página e só a caixa clicada subia).
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs, Overlays } from '../src/app/extensions.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { closeMaster, openMaster } from '../src/layouts/state.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { vnDoc } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

describe('W17 erick-07 — Ctrl+A no Slide Mestre', () => {
  it('com a caixa selecionada, Ctrl+A seleciona os objetos do layout e Shift+↑ sobe TODOS', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(vnDoc(), 'vn');
    act(() => store.getState().select({ slide: 'cena.s3', slides: ['cena.s3'], objects: [] }));
    const env: EditorEnv = { store, source: null, assets: null };
    render(
      <FluentProvider theme={vnboboTheme}>
        <EditorEnvProvider env={env}>
          <UiRegistriesProvider value={{ commands: createRegistry(), controls: createControlRegistry() }}>
            <Overlays defs={overlayDefs()} />
          </UiRegistriesProvider>
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const layout = () => store.getState().doc!.project.layouts!.find((l) => l.id === 'fala')!;
    const first = layout().objects![0]!.id;
    act(() => openMaster(store, { layout: 'fala', object: first }));
    const win = await screen.findByRole('dialog', { name: 'Slide Mestre' });
    const panel = win.querySelector('[data-master-panel]') as HTMLElement;
    await waitFor(() => expect(panel.querySelector(`[data-master-selected="${first}"]`)).not.toBeNull());
    const before = layout().objects!.map((o) => o.y);
    const stage = win.querySelector('[data-master-stage]') as HTMLElement;
    let ev!: KeyboardEvent;
    act(() => {
      ev = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
      stage.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true); // o navegador não seleciona o texto da página
    act(() => void fireEvent.keyDown(stage, { key: 'ArrowUp', shiftKey: true }));
    const after = layout().objects!.map((o) => o.y);
    expect(after).toEqual(before.map((y) => y - 10));
    act(() => void fireEvent.keyDown(stage, { key: 'z', ctrlKey: true }));
    expect(layout().objects!.map((o) => o.y)).toEqual(before);
    act(() => closeMaster(store));
  });
});
