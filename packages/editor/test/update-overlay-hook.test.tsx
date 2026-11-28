/**
 * A ligação da U1 ao ponto `*.overlay.tsx` (W14, `src/update/update.overlay.tsx`; 1 linha desde a W15 — o "só monta
 * aberta" mora no `UpdateDialog`): a janela das notas só MONTA aberta
 * (nenhum `<Dialog>` do Fluent fechado fica montado — com ele, a janela Personagens reaberta ficava com
 * `aria-hidden` no happy-dom: `characters-ui`, "Fala v0: renomear…"); o modelo começa a seguir a versão ao montar e
 * o gancho de diagnóstico dos roteiros (`__vnboboEditor.update`) existe antes da janela abrir. Cliente FALSO.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs, Overlays } from '../src/app/extensions.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import type { UpdateClient } from '../src/update/client.ts';
import { UPDATE_OVERLAYS } from '../src/update/dialog.tsx';
import { UpdateModelProvider } from '../src/update/hooks.tsx';
import { createUpdateModel } from '../src/update/model.ts';
import { REPO_STATUS } from '../src/update/protocol.ts';
import { OVERLAYS } from '../src/update/update.overlay.tsx';
import { fixtureStore } from './support.ts';

type Hooked = { __vnboboEditor?: Record<string, unknown> };
afterEach(() => {
  cleanup();
  delete (globalThis as Hooked).__vnboboEditor;
});

function setup() {
  const calls: string[] = [];
  const client: UpdateClient = {
    status: async () => (calls.push('status'), REPO_STATUS),
    check: async () => (calls.push('check'), REPO_STATUS),
    apply: async () => null,
    rollback: async () => null,
    settings: async () => REPO_STATUS,
  };
  const model = createUpdateModel({ client, pollMs: 5 });
  const env: EditorEnv = { store: fixtureStore().store, source: null, assets: null };
  (globalThis as Hooked).__vnboboEditor = {};
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UpdateModelProvider model={model}>
          <Overlays defs={OVERLAYS} />
        </UpdateModelProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return { model, calls, env };
}

describe('ligação da U1 ao ponto *.overlay.tsx (W14)', () => {
  it('a ligação é de 1 linha (W15): as MESMAS sobreposições da U1, e o recolhimento do app as traz', () => {
    expect(OVERLAYS).toBe(UPDATE_OVERLAYS);
    expect(OVERLAYS.map((o) => o.id)).toEqual(['update.corner', 'update.notes', 'update.restart']);
    const fromApp = overlayDefs().filter((o) => o.id.startsWith('update.'));
    expect(fromApp.map((o) => o.component)).toEqual(OVERLAYS.map((o) => o.component));
  });

  it('fechada: nada montado; o modelo começou e o gancho dos roteiros existe; abre e fecha pelo modelo', async () => {
    const { model, calls, env } = setup();
    await waitFor(() => expect(calls).toContain('status'));
    expect(model.store.getState().status?.mode).toBe('repo');
    const hook = (globalThis as Hooked).__vnboboEditor?.['update'] as { state(): unknown } | undefined;
    expect(hook?.state()).toBe(model.store.getState());
    expect(screen.queryByTestId('update-dialog')).toBeNull();
    expect(document.querySelector('.fui-DialogSurface, [role="dialog"]')).toBeNull();

    act(() => model.openNotes());
    expect(await screen.findByRole('dialog', { name: 'Versão nova do VNbobo' })).toBeTruthy();
    expect(env.store.getState().view.modals.some((m) => m.startsWith('update.notes'))).toBe(true);

    act(() => model.closeNotes());
    await waitFor(() => expect(screen.queryByTestId('update-dialog')).toBeNull());
    expect(env.store.getState().view.modals.some((m) => m.startsWith('update.notes'))).toBe(false);
    // reabrir: acessível de novo (o caso que o Dialog fechado sempre montado quebrava em outra janela)
    act(() => model.openNotes());
    expect(await screen.findByRole('dialog', { name: 'Versão nova do VNbobo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeTruthy();
    model.dispose();
  });
});
