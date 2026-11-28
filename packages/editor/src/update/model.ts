/**
 * Estado da "Versão nova do VNbobo" na página (um por janela, fora do documento: vale na tela inicial e com
 * qualquer projeto aberto). Lê o `status` do servidor ao abrir (e enquanto ele confere), e conduz o "Atualizar
 * agora": GRAVA o projeto aberto, pede ao servidor, acompanha o progresso, espera o VNbobo voltar na versão nova
 * e recarrega a página (mesma origem: diário, Recentes e preferências continuam). NUNCA atualiza sozinho — só
 * `update()`/`rollback()`, chamados por um clique.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import { createUpdateClient, type UpdateClient } from './client.ts';
import type { UpdateFailure, UpdateStatus } from './protocol.ts';

export interface UpdateModelState {
  readonly status: UpdateStatus | null;
  /** A janela "Versão nova do VNbobo" está aberta. */
  readonly notesOpen: boolean;
  /** O que a página está fazendo antes de o servidor assumir. */
  readonly pending: 'saving' | 'starting' | null;
  /** Recusa ou falha para mostrar (da página ou do servidor). */
  readonly failure: UpdateFailure | null;
  /** Esperando o VNbobo abrir de novo nesta versão. */
  readonly waitingFor: string | null;
  /** A espera passou do limite (o VNbobo não voltou sozinho). */
  readonly waitFailed: boolean;
}

export interface UpdateModelOptions {
  readonly client?: UpdateClient;
  /** Recarrega a página quando a versão nova responde. */
  readonly reload?: () => void;
  /** Intervalo da leitura do progresso (ms). */
  readonly pollMs?: number;
  /** Até quando acompanhar a conferência automática ao abrir (ms). */
  readonly checkWaitMs?: number;
  /** Até quando esperar o VNbobo voltar depois de trocar (ms). */
  readonly restartWaitMs?: number;
  readonly now?: () => number;
}

/** Grava o projeto aberto antes de reiniciar; `false` = não gravou (a atualização não começa). */
export type SaveBeforeRestart = () => Promise<boolean>;

export interface UpdateModel {
  readonly store: StoreApi<UpdateModelState>;
  /** Lê o estado ao abrir a janela (uma vez; idempotente). */
  start(): void;
  refresh(): Promise<UpdateStatus | null>;
  openNotes(): void;
  closeNotes(): void;
  update(save?: SaveBeforeRestart): Promise<void>;
  rollback(save?: SaveBeforeRestart): Promise<void>;
  checkNow(): Promise<UpdateStatus | null>;
  setEnabled(enabled: boolean): Promise<void>;
  dispose(): void;
}

export const INITIAL_UPDATE_STATE: UpdateModelState = {
  status: null,
  notesOpen: false,
  pending: null,
  failure: null,
  waitingFor: null,
  waitFailed: false,
};

const pageFailure = (action: UpdateFailure['action'], code: string, message: string): UpdateFailure => ({
  code,
  message,
  action,
  at: new Date().toISOString(),
});

export function createUpdateModel(opts: UpdateModelOptions = {}): UpdateModel {
  const client = opts.client ?? createUpdateClient();
  const pollMs = opts.pollMs ?? 500;
  const checkWaitMs = opts.checkWaitMs ?? 30_000;
  const restartWaitMs = opts.restartWaitMs ?? 120_000;
  const now = opts.now ?? Date.now;
  const reload = opts.reload ?? (() => globalThis.location?.reload());
  const store = createStore<UpdateModelState>(() => INITIAL_UPDATE_STATE);
  let started = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const set = (patch: Partial<UpdateModelState>): void => store.setState(patch);
  const sleep = (ms: number): Promise<void> =>
    new Promise((ok) => {
      timer = setTimeout(() => {
        timer = null;
        ok();
      }, ms);
    });

  async function refresh(): Promise<UpdateStatus | null> {
    const s = await client.status();
    if (s && !disposed) set({ status: s });
    return s;
  }

  /** Acompanha a conferência automática do começo (o aviso aparece assim que ela acaba). */
  async function followCheck(): Promise<void> {
    const until = now() + checkWaitMs;
    let s = await refresh();
    // a versão nova não abriu e o VNbobo voltou sozinho: a pessoa precisa saber (a janela que esperava recarregou)
    if (s?.error?.code === 'switch-failed') set({ failure: s.error, notesOpen: true });
    while (!disposed && s?.checking && now() < until) {
      await sleep(pollMs);
      s = await refresh();
    }
  }

  /** Espera o servidor responder já na versão `to` (ele sai, o VNbobo.cmd abre a nova) e recarrega. */
  async function waitForVersion(to: string): Promise<void> {
    set({ waitingFor: to, waitFailed: false, notesOpen: false });
    const until = now() + restartWaitMs;
    while (!disposed && now() < until) {
      await sleep(pollMs);
      const s = await client.status();
      if (!s) continue; // fora do ar no meio da troca
      if (s.version === to && !s.restarting) {
        set({ status: s });
        reload();
        return;
      }
      if (!s.restarting && !s.job && s.error) {
        // a troca falhou antes de sair: o servidor continua na versão de antes
        set({ status: s, waitingFor: null, failure: s.error, notesOpen: true });
        return;
      }
    }
    if (!disposed) set({ waitFailed: true });
  }

  /** Acompanha o trabalho no servidor até reiniciar (ou falhar). */
  async function followJob(): Promise<void> {
    for (;;) {
      if (disposed) return;
      const s = await client.status();
      if (s) set({ status: s });
      if (s?.restarting) return waitForVersion(s.restarting.to);
      if (s && !s.job) {
        if (s.error) set({ failure: s.error, notesOpen: true });
        return;
      }
      if (!s) {
        // o servidor saiu antes de responder com `restarting`: espera a versão que estava vindo
        const to = store.getState().status?.job?.to;
        if (to) return waitForVersion(to);
      }
      await sleep(pollMs);
    }
  }

  async function begin(kind: 'update' | 'rollback', save?: SaveBeforeRestart): Promise<void> {
    const st = store.getState();
    if (st.pending || st.waitingFor || st.status?.job) return;
    set({ failure: null, pending: 'saving' });
    try {
      if (save && !(await save())) {
        set({
          failure: pageFailure(
            kind,
            'not-saved',
            'Salve o projeto antes: o VNbobo abre de novo para trocar de versão. Nada foi mudado.',
          ),
        });
        return;
      }
      set({ pending: 'starting' });
      const r = kind === 'update' ? await client.apply() : await client.rollback();
      if (!r) {
        set({
          failure: pageFailure(kind, 'network', 'O VNbobo não respondeu. Nada foi mudado.'),
        });
        return;
      }
      set({ status: r.status });
      if (!r.started) {
        set({ failure: r.error ?? null });
        return;
      }
    } finally {
      set({ pending: null });
    }
    await followJob();
  }

  return {
    store,
    start() {
      if (started) return;
      started = true;
      void followCheck();
    },
    refresh,
    openNotes: () => set({ notesOpen: true }),
    closeNotes: () => set({ notesOpen: false, failure: null }),
    update: (save) => begin('update', save),
    rollback: (save) => begin('rollback', save),
    async checkNow() {
      set({ failure: null });
      const s = await client.check();
      if (s) set({ status: s, failure: s.error?.action === 'check' ? s.error : null });
      else set({ failure: pageFailure('check', 'network', 'O VNbobo não respondeu.') });
      return s;
    },
    async setEnabled(enabled) {
      const s = await client.settings(enabled);
      if (s) set({ status: s });
    },
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
    },
  };
}

let shared: UpdateModel | null = null;

/** O modelo da janela (criado na 1ª vez que alguém pede). */
export function updateModel(): UpdateModel {
  shared ??= createUpdateModel();
  return shared;
}

/** Testes: troca (ou esquece, com `null`) o modelo da janela. */
export function setUpdateModelForTests(m: UpdateModel | null): void {
  shared?.dispose();
  shared = m;
}
