// @vitest-environment happy-dom
/**
 * W17 — conserto do grupo editor: as MENSAGENS e o Backstage (projeto SINTÉTICO `minimal`):
 * - erick-11: confirmação de comando (`ctx.info`: "Layout … criado", "Criadas as peças…") sai com o ícone de
 *   INFORMAÇÃO; junto de um aviso, continua aviso;
 * - AMIGO-04: a confirmação de informação que já saiu da tela não volta ao remontar a barra (abrir outro projeto); a
 *   "Migração concluída" diz de qual projeto;
 * - AMIGO-04 (verificador): Concluir migração com o Backstage aberto responde NO Backstage; abrir OUTRO projeto logo
 *   depois não leva a confirmação para a barra dele (a informação solta de outra época não aparece);
 * - ROB-08: Arquivo › Fechar com o Backstage aberto cai em Abrir (não na área em branco);
 * - ROB-09: Esc fecha o Backstage (como o Voltar).
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import type { Project } from '@vnbobo/format';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { migrationDoneText } from '../src/app/backstage/actions.ts';
import { Backstage } from '../src/app/backstage/Backstage.tsx';
import { topDialog } from '../src/app/backstage/dialogs.ts';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { useScriptOnSlide, newScript } from '../src/code/doc-commands.ts';
import { minigameTemplate } from '../src/code/templates.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { defineCommand } from '../src/doc/command.ts';
import { createDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { sessionOf } from '../src/io/session.ts';
import { ioView } from '../src/io/view.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { INFO_MESSAGE_MS, StatusBar } from '../src/status/StatusBar.tsx';
import { memSource, twoSectionFiles } from './io-support.ts';
import { fixtureDoc, fixtureProject, fixtureStore, seqUlid } from './support.ts';

const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const note = defineCommand<{ info?: string; warn?: string }>({
  id: 'test.note',
  label: 'Nota',
  apply(draft, a, ctx) {
    draft.project.title = `${draft.project.title}!`;
    if (a.warn) ctx.warn(a.warn);
    if (a.info) ctx.info(a.info);
  },
});

describe('erick-11 — confirmação com ícone de informação', () => {
  it('só `ctx.info` = informação; com `ctx.warn` junto = aviso (uma mensagem só)', () => {
    const { store } = fixtureStore();
    store.getState().dispatch(note, { info: 'Layout "X" criado com 3 vagas.' });
    expect(store.getState().messages.at(-1)).toMatchObject({ level: 'info', text: 'Layout "X" criado com 3 vagas.' });
    store.getState().dispatch(note, { info: 'Criado.', warn: 'Mas 1 animação ficou de fora.' });
    expect(store.getState().messages.at(-1)).toMatchObject({
      level: 'warning',
      text: 'Mas 1 animação ficou de fora. Criado.',
    });
  });

  it('Usar neste slide (as peças do minigame criadas): informação, não aviso', () => {
    const { project, sections } = fixtureProject();
    const s0 = sections[0]!.slides[0]!;
    sections[0]!.slides[0] = { ...s0, objects: [] };
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(createDoc(project, sections), 'minimal');
    store.getState().dispatch(newScript, { name: 'heli', text: minigameTemplate('heli'), module: true });
    expect(store.getState().dispatch(useScriptOnSlide, { slide: s0.id, module: 'heli' })).toBe(true);
    expect(store.getState().messages.at(-1)).toMatchObject({
      level: 'info',
      text: expect.stringMatching(/^Criadas as peças/),
    });
  });
});

function mountBar(store: EditorEnv['store']): () => void {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  const r = render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>
          <StatusBar />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return () => r.unmount();
}

describe('AMIGO-04 — a confirmação de um projeto não reaparece no outro', () => {
  it('a confirmação "Migração concluída" diz DE QUAL projeto (a mensagem solta atravessa a troca, regra do store)', () => {
    expect(migrationDoneText('Jogo teste')).toBe('Migração concluída: o importador não regrava mais "Jogo teste".');
    expect(migrationDoneText('Jogo teste', true)).toMatch(/"Jogo teste"; ele agora é do editor.$/);
    expect(migrationDoneText(undefined)).toMatch(/este projeto/);
  });

  it('a barra REMONTADA não mostra de novo a informação que já saiu da tela', () => {
    vi.useFakeTimers();
    const { store } = fixtureStore();
    let unmount = mountBar(store);
    act(() => store.getState().notify('info', 'Migração concluída.'));
    expect(screen.queryByText('Migração concluída.')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(INFO_MESSAGE_MS + 100));
    expect(screen.queryByText('Migração concluída.')).toBeNull();
    unmount();
    unmount = mountBar(store);
    expect(screen.queryByText('Migração concluída.')).toBeNull();
    unmount();
  });
});

function mountBackstage(store: EditorEnv['store'], onClose?: () => void): void {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  const fetcher = (async () => new Response('[]', { status: 200 })) as unknown as typeof fetch;
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>
          <Backstage onOpenDev={() => undefined} fetcher={fetcher} pages={[]} {...(onClose ? { onClose } : {})} />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
}

/** Projeto importado SINTÉTICO (em migração) com o título dado. */
const imported =
  (title: string) =>
  (p: Project): void => {
    p.title = title;
    p.import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ file: 'x.pptx', chapter: 'demo', bytes: 1 }],
    };
  };

describe('AMIGO-04 (verificador) — concluir pelo Backstage e abrir outro projeto', () => {
  async function openMigrating(store: EditorEnv['store'], title: string): Promise<void> {
    const r = await openProjectInto(store, memSource(twoSectionFiles(imported(title)), title), {
      journal: null,
      lock: false,
      autosave: false,
      confirm: false,
    });
    expect(r.errors).toEqual([]);
    expect(ioView(store.getState()).migrating).toBe(true);
  }
  async function concludeInBackstage(store: EditorEnv['store']): Promise<void> {
    mountBackstage(store, () => undefined);
    act(() => screen.getByTestId('backstage-conclude').click());
    await waitFor(() => expect(topDialog(store)?.kind).toBe('conclude'));
    const ask = topDialog(store) as { resolve(a: boolean): void };
    await act(async () => ask.resolve(true));
    await waitFor(() => expect(ioView(store.getState()).migrating).toBe(false));
  }
  const done = (store: EditorEnv['store']): void => {
    for (const c of sessionOf(store).cleanups.splice(0)) c();
  };

  it('a confirmação aparece NO Backstage; Abrir › outro projeto em migração: a barra dele não a mostra', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    await openMigrating(store, 'Trava Dois');
    await concludeInBackstage(store);
    expect(screen.getByTestId('backstage-message').textContent).toContain(migrationDoneText('Trava Dois', true));
    cleanup();
    // Abrir › OUTRO projeto (o Backstage fecha; a janela do outro, com a barra de status, aparece)
    await openMigrating(store, 'Outro Jogo');
    mountBar(store);
    expect(screen.queryByText(/Migração concluída/)).toBeNull();
    expect(ioView(store.getState()).migrating).toBe(true);
    done(store);
  });

  it('Voltar ao projeto concluído: a barra dele mostra a confirmação (o caminho que já estava certo)', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    await openMigrating(store, 'Trava Dois');
    await concludeInBackstage(store);
    cleanup();
    mountBar(store);
    expect(screen.getByText(migrationDoneText('Trava Dois', true))).not.toBeNull();
    done(store);
  });

  it('o Backstage NÃO repete a mensagem que já existia quando ele abriu', () => {
    const { store } = fixtureStore();
    act(() => store.getState().notify('info', 'Salvo antes de abrir o Arquivo.'));
    mountBackstage(store, () => undefined);
    expect(screen.queryByTestId('backstage-message')).toBeNull();
    act(() => store.getState().notify('error', 'Não foi possível salvar.'));
    expect(screen.getByTestId('backstage-message').textContent).toContain('Não foi possível salvar.');
  });
});

describe('ROB-08 / ROB-09 — Backstage', () => {
  it('Fechar com o Backstage aberto em Informações: a página vira Abrir (Projetos locais), não fica em branco', async () => {
    const { store } = fixtureStore();
    mountBackstage(store, () => undefined);
    expect(screen.getByTestId('backstage-info').getAttribute('aria-current')).toBe('page');
    act(() => store.getState().close());
    expect(screen.getByTestId('backstage-open').getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Projetos locais')).not.toBeNull();
  });

  it('Esc volta ao projeto (como o Voltar); sem projeto (tela inicial), Esc não faz nada', () => {
    const { store } = fixtureStore();
    const closed: number[] = [];
    mountBackstage(store, () => closed.push(1));
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(closed).toEqual([1]);
    cleanup();
    mountBackstage(createEditorStore());
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(screen.getByTestId('start-screen')).not.toBeNull();
  });
});
