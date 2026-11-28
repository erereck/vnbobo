/**
 * "Versão nova do VNbobo" na página (F7, U1): a barra de status mostra "Versão nova (0.9) — O que mudou ·
 * Atualizar" só com versão nova CONFERIDA; NUNCA atualiza sozinho; "Atualizar" grava antes, pede ao servidor,
 * acompanha, cobre a janela enquanto o VNbobo abre de novo e recarrega quando a versão nova responde; recusas em
 * pt-BR; Opções › Atualizações (desligar, Procurar agora, Voltar); comando `app.update`. Servidor FALSO (cliente
 * na memória) — nada de rede.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createEditorStore } from '../src/doc/store.ts';
import type { UpdateClient } from '../src/update/client.ts';
import { updateCommands } from '../src/update/commands.ts';
import { UpdateCorner, UpdateDialog, UpdateRestartCover, UPDATE_OVERLAYS } from '../src/update/dialog.tsx';
import { saveOpenProject, UpdateModelProvider } from '../src/update/hooks.tsx';
import { createUpdateModel, type UpdateModel } from '../src/update/model.ts';
import { UpdateOptionsSection, UPDATE_OPTION_SECTIONS } from '../src/update/options-section.tsx';
import {
  REPO_STATUS,
  type AvailableUpdate,
  type UpdateFailure,
  type UpdateStartReply,
  type UpdateStatus,
} from '../src/update/protocol.ts';
import { UpdateStatusItem, UPDATE_STATUS_ITEMS } from '../src/update/status-item.tsx';
import { downloadSummary, formatMB, jobLabel } from '../src/update/text.ts';
import { fixtureStore } from './support.ts';

afterEach(cleanup);

const AVAILABLE: AvailableUpdate = {
  version: '0.9.0',
  date: '2026-11-02',
  notes: ['Publicar no GitHub Pages com 1 clique', 'Importar do PowerPoint'],
  downloadBytes: 1_310_720,
  parts: [
    { name: 'app', label: 'editor', bytes: 1_310_720, changed: true },
    { name: 'fonts', label: 'fontes e imagens', bytes: 16_700_000, changed: false },
    { name: 'node', label: 'Node.js', bytes: 39_500_000, changed: false },
  ],
  needsFullPackage: false,
};

const base = (over: Partial<UpdateStatus> = {}): UpdateStatus => ({
  mode: 'portable',
  version: '0.8.0',
  configured: true,
  enabled: true,
  checking: false,
  lastCheckAt: '2026-11-02T10:00:00.000Z',
  available: AVAILABLE,
  job: null,
  error: null,
  previous: null,
  restarting: null,
  ...over,
});

/** Servidor falso na memória: a sequência de estados que o `status` devolve e o que os POSTs fazem. */
function fakeServer(initial: UpdateStatus) {
  let current: UpdateStatus | null = initial;
  const calls: string[] = [];
  const queue: (UpdateStatus | null)[] = [];
  const client: UpdateClient = {
    status: async () => {
      calls.push('status');
      if (queue.length) current = queue.shift() ?? null;
      return current;
    },
    check: async () => {
      calls.push('check');
      return current;
    },
    apply: vi.fn(async (): Promise<UpdateStartReply | null> => {
      calls.push('apply');
      return { started: true, status: current as UpdateStatus };
    }),
    rollback: vi.fn(async (): Promise<UpdateStartReply | null> => {
      calls.push('rollback');
      return { started: true, status: current as UpdateStatus };
    }),
    settings: vi.fn(async (enabled: boolean) => {
      calls.push(`settings:${enabled}`);
      current = { ...(current as UpdateStatus), enabled };
      return current;
    }),
  };
  return {
    client,
    calls,
    /** Os próximos `status` devolvem estes, em ordem (depois fica o último). */
    then: (...s: (UpdateStatus | null)[]) => void queue.push(...s),
    set: (s: UpdateStatus | null) => void (current = s),
  };
}

function setup(initial: UpdateStatus, opts: { doc?: boolean } = {}) {
  const server = fakeServer(initial);
  const reload = vi.fn();
  const model = createUpdateModel({ client: server.client, reload, pollMs: 5, restartWaitMs: 2_000 });
  const store = opts.doc === false ? createEditorStore() : fixtureStore().store;
  const env: EditorEnv = { store, source: null, assets: null };
  const wrap = (children: ReactNode) => (
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UpdateModelProvider model={model}>{children}</UpdateModelProvider>
      </EditorEnvProvider>
    </FluentProvider>
  );
  return { server, model, reload, env, wrap };
}

async function started(model: UpdateModel): Promise<void> {
  model.start();
  await waitFor(() => expect(model.store.getState().status).not.toBeNull());
}

describe('textos', () => {
  it('tamanhos, o que baixar e o progresso em pt-BR', () => {
    expect(formatMB(1_310_720)).toBe('1,3 MB');
    expect(formatMB(41_000_000)).toBe('41 MB');
    expect(formatMB(850_000)).toBe('850 KB');
    expect(downloadSummary(AVAILABLE)).toBe('1,3 MB (só o editor)');
    expect(
      downloadSummary({
        ...AVAILABLE,
        downloadBytes: 40_810_720,
        parts: AVAILABLE.parts.map((p) => ({ ...p, changed: p.name !== 'fonts' })),
      }),
    ).toBe('41 MB (editor e Node.js)');
    expect(
      jobLabel({ kind: 'update', to: '0.9.0', phase: 'baixando', doneBytes: 655_360, totalBytes: 1_310_720 }),
    ).toBe('Baixando 655 KB de 1,3 MB (50 %)');
    // a fase de verdade (as partes iguais são conferidas enquanto a nova é baixada)
    expect(jobLabel({ kind: 'update', to: '0.9.0', phase: 'montando', doneBytes: 0, totalBytes: 1 })).toBe(
      'Conferindo o que não mudou…',
    );
    expect(jobLabel({ kind: 'update', to: '0.9.0', phase: 'conferindo', doneBytes: 1, totalBytes: 1 })).toBe(
      'Conferindo a versão nova…',
    );
  });
});

describe('barra de status', () => {
  it('versão nova conferida: "Versão nova (0.9) — O que mudou · Atualizar"; nada instala sozinho', async () => {
    const { model, server, wrap } = setup(base());
    await started(model);
    render(wrap(<UpdateStatusItem />));
    expect(screen.getByTestId('update-status').textContent).toBe('Versão nova (0.9) —O que mudou·Atualizar');
    await act(async () => new Promise((ok) => setTimeout(ok, 50)));
    expect(server.client.apply).not.toHaveBeenCalled();
    expect(server.calls.filter((c) => c !== 'status')).toEqual([]);
  });

  it('sem versão nova, fora do pacote, ou servidor sem a rota: NADA na barra', async () => {
    for (const s of [base({ available: null }), REPO_STATUS, null]) {
      const { model, wrap } = setup(s ?? base());
      if (!s) model.store.setState({ status: null });
      else await started(model);
      const { container } = render(wrap(<UpdateStatusItem />));
      expect(container.textContent).toBe('');
      cleanup();
    }
  });

  it('Atualizar: grava ANTES, pede ao servidor, acompanha, cobre a janela e recarrega quando a 0.9 responde', async () => {
    const { model, server, reload, wrap } = setup(base());
    await started(model);
    const order: string[] = [];
    server.client.apply = vi.fn(async () => {
      order.push('apply');
      return {
        started: true,
        status: base({ job: { kind: 'update', to: '0.9.0', phase: 'baixando', doneBytes: 0, totalBytes: 1_310_720 } }),
      };
    });
    server.then(
      base({ job: { kind: 'update', to: '0.9.0', phase: 'baixando', doneBytes: 655_360, totalBytes: 1_310_720 } }),
      base({ restarting: { to: '0.9.0' }, available: null }),
      null, // fora do ar no meio da troca
      null,
      base({ version: '0.9.0', available: null, previous: '0.8.0' }),
    );
    render(
      wrap(
        <>
          <UpdateStatusItem />
          <UpdateRestartCover />
        </>,
      ),
    );
    await act(async () => {
      await model.update(async () => {
        order.push('save');
        return true;
      });
    });
    expect(order).toEqual(['save', 'apply']);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(model.store.getState().waitingFor).toBe('0.9.0');
    expect(screen.getByTestId('update-restart').textContent).toMatch(/Abrindo o VNbobo na versão 0\.9…/);
  });

  it('não gravou → não pede nada ao servidor; a frase diz para salvar', async () => {
    const { model, server } = setup(base());
    await started(model);
    await model.update(async () => false);
    expect(server.client.apply).not.toHaveBeenCalled();
    expect(model.store.getState().failure?.message).toMatch(/Salve o projeto antes/);
  });

  it('o servidor recusa (assinatura) → a janela abre com a frase; nada recarrega', async () => {
    const { model, server, reload, wrap } = setup(base());
    await started(model);
    const refusal: UpdateFailure = {
      code: 'bad-signature',
      message:
        'A assinatura da versão nova não confere: o arquivo foi alterado no caminho ou não é do autor. Nada foi mudado no VNbobo.',
      action: 'update',
      at: '2026-11-02T10:00:00.000Z',
    };
    server.client.apply = vi.fn(async () => ({
      started: true,
      status: base({ job: { kind: 'update', to: '0.9.0', phase: 'conferindo', doneBytes: 0, totalBytes: 0 } }),
    }));
    server.then(base({ error: refusal }));
    render(wrap(<UpdateDialog />));
    await act(async () => model.update(async () => true));
    expect(reload).not.toHaveBeenCalled();
    expect(model.store.getState().notesOpen).toBe(true);
    expect((await screen.findByTestId('update-failure')).textContent).toMatch(/assinatura da versão nova não confere/);
  });
});

describe('janela "Versão nova do VNbobo"', () => {
  it('versão, data, notas, o que baixar e o que acontece; Depois fecha sem instalar', async () => {
    const { model, server, wrap } = setup(base());
    await started(model);
    render(wrap(<UpdateDialog />));
    act(() => model.openNotes());
    expect((await screen.findByTestId('update-version')).textContent).toBe(
      'Versão 0.9 (2 de nov. de 2026) — você está na 0.8.',
    );
    expect(screen.getByTestId('update-notes-list').textContent).toMatch(/Publicar no GitHub Pages com 1 clique/);
    expect(screen.getByTestId('update-download').textContent).toBe('Vai baixar 1,3 MB (só o editor).');
    expect(screen.getByTestId('update-dialog').textContent).toMatch(
      /Seus jogos \(a pasta de projetos, em Documentos\) não são tocados/,
    );
    fireEvent.click(screen.getByText('Depois'));
    expect(model.store.getState().notesOpen).toBe(false);
    expect(server.client.apply).not.toHaveBeenCalled();
  });

  it('precisa do zip novo: aviso e sem "Atualizar agora"', async () => {
    const { model, wrap } = setup(base({ available: { ...AVAILABLE, needsFullPackage: true } }));
    await started(model);
    render(wrap(<UpdateDialog />));
    act(() => model.openNotes());
    expect((await screen.findByTestId('update-dialog')).textContent).toMatch(/precisa do pacote novo/);
    // W19: a raiz do zip é VNbobo\ — nada de "por cima desta pasta" (num pacote Novelo criaria outra pasta ao lado)
    expect(screen.getByTestId('update-dialog').textContent).toMatch(/abra pelo VNbobo\.cmd da pasta nova/);
    expect(screen.getByTestId('update-dialog').textContent).not.toMatch(/por cima/);
    expect(screen.queryByTestId('update-apply-now')).toBeNull();
  });

  it('a versão nova não abriu e o VNbobo voltou sozinho: a janela abre com a frase ao carregar', async () => {
    const failed: UpdateFailure = {
      code: 'switch-failed',
      message:
        'A versão 0.9.0 não abriu neste computador e o VNbobo voltou sozinho para a 0.8.0. Seus projetos não foram tocados.',
      action: 'update',
      at: '2026-11-02T10:00:00.000Z',
    };
    const { model, wrap } = setup(base({ available: null, error: failed }));
    render(wrap(<UpdateDialog />));
    expect((await screen.findByTestId('update-failure')).textContent).toMatch(/voltou sozinho para a 0\.8\.0/);
  });

  it('tela inicial (sem projeto): o aviso num canto; com projeto aberto, não (fica na barra)', async () => {
    const a = setup(base(), { doc: false });
    await started(a.model);
    render(a.wrap(<UpdateCorner />));
    expect(screen.getByTestId('update-corner').textContent).toMatch(/Versão nova \(0\.9\)/);
    cleanup();
    const b = setup(base());
    await started(b.model);
    const { container } = render(b.wrap(<UpdateCorner />));
    expect(container.textContent).toBe('');
  });
});

describe('Opções › Atualizações e o comando', () => {
  it('a caixa segue o servidor até a pessoa mexer; OK grava; Procurar agora; Voltar com a anterior', async () => {
    const { model, server, wrap } = setup(base({ enabled: false, previous: '0.7.0' }));
    let commit: (() => void) | null = null;
    render(
      wrap(
        <UpdateOptionsSection
          onCommit={(fn) => {
            commit = fn;
            return () => undefined;
          }}
        />,
      ),
    );
    const box = (): HTMLInputElement =>
      screen.getByTestId('update-enabled').querySelector('input') ??
      (screen.getByTestId('update-enabled') as HTMLInputElement);
    await screen.findByTestId('update-enabled');
    await waitFor(() => expect(box().checked).toBe(false));
    act(() => (commit as unknown as () => void)());
    expect(server.client.settings).not.toHaveBeenCalled(); // não mexeu: nada gravado
    fireEvent.click(box());
    act(() => (commit as unknown as () => void)());
    await waitFor(() => expect(server.client.settings).toHaveBeenCalledWith(true));
    fireEvent.click(screen.getByTestId('update-check-now'));
    await waitFor(() => expect(server.calls).toContain('check'));
    const back = screen.getByTestId('update-rollback');
    expect(back.textContent).toBe('Voltar à versão anterior (0.7)');
    fireEvent.click(back);
    await waitFor(() => expect(server.client.rollback).toHaveBeenCalledTimes(1));
  });

  it('fora do pacote: só a explicação', async () => {
    const { model, wrap } = setup(REPO_STATUS);
    await started(model);
    render(wrap(<UpdateOptionsSection onCommit={() => () => undefined} />));
    // W15 (AC1): sem contradição no pacote sem o atualizador (que também abre pelo VNbobo.cmd)
    const text = screen.getByTestId('update-options').textContent ?? '';
    expect(text).toMatch(/não se atualiza sozinho[\s\S]*zip novo[\s\S]*Documentos\\VNbobo/);
    expect(text).not.toMatch(/é do VNbobo portátil/);
    // W19: quem vem do Novelo continua em Documentos\Novelo
    expect(text).toMatch(/ou Documentos\\Novelo/);
  });

  it('app.update: desabilitado fora do pacote; com versão nova abre a janela; sem, procura e abre', async () => {
    const a = setup(REPO_STATUS);
    await started(a.model);
    const [cmdA] = updateCommands(() => a.model);
    expect(cmdA?.enabled?.(a.env)).toBe(false);
    const b = setup(base({ available: null }));
    await started(b.model);
    const [cmdB] = updateCommands(() => b.model);
    expect(cmdB?.id).toBe('app.update');
    expect(cmdB?.label).toBe('Versão nova do VNbobo');
    expect(cmdB?.enabled?.(b.env)).toBe(true);
    await cmdB?.run(b.env);
    expect(b.server.calls).toContain('check');
    expect(b.model.store.getState().notesOpen).toBe(true);
    expect(b.server.client.apply).not.toHaveBeenCalled();
  });

  it('saveOpenProject: sem alteração não grava nada (e sem projeto também)', async () => {
    const { env } = setup(base());
    expect(await saveOpenProject(env)()).toBe(true);
    const empty = setup(base(), { doc: false });
    expect(await saveOpenProject(empty.env)()).toBe(true);
  });

  it('as definições para os pontos de extensão (a ligação é pedido): IDs e lados', () => {
    expect(UPDATE_STATUS_ITEMS.map((i) => [i.id, i.side])).toEqual([['app.update', 'end']]);
    expect(UPDATE_OVERLAYS.map((o) => o.id)).toEqual(['update.corner', 'update.notes', 'update.restart']);
    expect(UPDATE_OPTION_SECTIONS.map((o) => o.title)).toEqual(['Atualizações']);
  });
});
