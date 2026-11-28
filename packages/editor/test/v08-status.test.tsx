// @vitest-environment happy-dom
/**
 * V08 — achado do roteiro do capítulo de teste no Edge (`e2e/V08-chapter.ts`): a mensagem de INFORMAÇÃO da barra
 * ("Mudou também 1 slide vinculado…", a frase do alcance da F5) flutuava sobre a aba Fala e ficava até alguém fechar —
 * tapando o Mais ▾, a Nova Fala e o seletor de alcance. Agora a de informação SEM botão sai da tela depois de
 * `INFO_MESSAGE_MS` (continua no store); avisos, erros e as que têm botão ficam até fechar.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { INFO_MESSAGE_MS, StatusBar } from '../src/status/StatusBar.tsx';
import { fixtureStore } from './support.ts';

const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function mount(): EditorEnv['store'] {
  const { store } = fixtureStore();
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>
          <StatusBar />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return store;
}

describe('V08 — a mensagem da barra não fica tapando a aba Fala', () => {
  it('informação sem botão sai da tela depois de INFO_MESSAGE_MS (fica no store); a próxima aparece de novo', () => {
    vi.useFakeTimers();
    const store = mount();
    act(() => store.getState().notify('info', 'Mudou também 1 slide vinculado: slide 3 (Ctrl+Z desfaz).'));
    expect(screen.queryByText(/Mudou também 1 slide vinculado/)).not.toBeNull();
    act(() => void vi.advanceTimersByTime(INFO_MESSAGE_MS - 100));
    expect(screen.queryByText(/Mudou também 1 slide vinculado/)).not.toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.queryByText(/Mudou também 1 slide vinculado/)).toBeNull();
    expect(store.getState().messages.at(-1)?.text).toMatch(/Mudou também/);
    act(() => store.getState().notify('info', 'Salvo.'));
    expect(screen.queryByText('Salvo.')).not.toBeNull();
  });

  it('aviso e erro ficam até fechar', () => {
    vi.useFakeTimers();
    const store = mount();
    act(() => store.getState().notify('warning', 'O projeto ainda está carregando.'));
    act(() => void vi.advanceTimersByTime(INFO_MESSAGE_MS * 3));
    expect(screen.queryByText('O projeto ainda está carregando.')).not.toBeNull();
    act(() => store.getState().notify('error', 'Não deu para gravar.'));
    act(() => void vi.advanceTimersByTime(INFO_MESSAGE_MS * 3));
    expect(screen.queryByText('Não deu para gravar.')).not.toBeNull();
  });
});
