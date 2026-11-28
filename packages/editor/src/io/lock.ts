/**
 * Trava entre ABAS (docs/EDITOR.md §8.3 item 4): o mesmo projeto aberto numa 2ª aba abre SOMENTE
 * LEITURA (com aviso) — duas abas gravando o mesmo arquivo perdem trabalho em silêncio.
 *
 * - `navigator.locks.request('novelo:<chave>', { ifAvailable: true })`: a 1ª aba segura a trava
 *   enquanto o projeto estiver aberto nela; a 2ª não consegue → somente leitura.
 * - `BroadcastChannel('novelo-editor')`: a 2ª aba avisa a 1ª ("também aberto em outra aba, só
 *   leitura"); a 1ª avisa quando solta a trava (a 2ª pode reabrir para editar). Sem Web Locks (navegador
 *   antigo), o canal faz o papel da trava: "quem tem X?" → a dona responde em até 150 ms.
 *
 * A chave é o `uid` do `editor.json` (estável entre pastas de mesmo nome) ou, antes da 1ª gravação,
 * `source.key + project.id` — a sessão segura as duas quando o `uid` nasce.
 */

export const LOCK_CHANNEL = 'novelo-editor';
const PROBE_MS = 150;
/** De quanto em quanto tempo a aba SOMENTE LEITURA confere se a dona soltou a trava sem avisar (janela fechada). */
export const RELEASE_POLL_MS = 2000;
/** Quanto a abertura espera a trava que ESTA aba acabou de soltar (o navegador solta depois, assíncrono). */
const OWN_RELEASE_WAIT_MS = 2000;

/**
 * W17 (AMIGO-02): a trava que esta aba está SOLTANDO, por nome — a promessa do `locks.request` só resolve quando o
 * navegador de fato soltou. Reabrir o mesmo projeto (Arquivo › Abrir, Reimportar) pedia a trava com `ifAvailable`
 * antes disso e abria SOMENTE LEITURA dizendo, falsamente, que havia outra aba.
 */
const releasing = new Map<string, Promise<unknown>>();
/** As travas que ESTE JavaScript (esta aba) segura agora, por nome (a promessa resolve quando o navegador soltou). */
const heldHere = new Map<string, Promise<unknown>>();
/** Quanto esperar uma trava desta mesma aba que ainda não começou a ser solta (sessão velha da abertura anterior). */
const OWN_HOLD_WAIT_MS = 400;

export type LockMessage =
  | { type: 'who'; name: string; from: string }
  | { type: 'mine'; name: string; from: string }
  | { type: 'readonly-opened'; name: string; from: string }
  | { type: 'released'; name: string; from: string };

export interface TabLock {
  readonly name: string;
  /** `true` = outra aba tem o projeto: esta fica somente leitura. */
  readonly readOnly: boolean;
  /** Solta a trava (e avisa as outras abas). Idempotente. */
  release(): void;
}

export interface LockEnv {
  locks?: (Pick<LockManager, 'request'> & Partial<Pick<LockManager, 'query'>>) | null;
  /** (Testes) intervalo da conferência da aba somente leitura (padrão `RELEASE_POLL_MS`). */
  pollMs?: number;
  channel?: (name: string) => Pick<BroadcastChannel, 'postMessage' | 'close'> & {
    onmessage: ((ev: MessageEvent) => void) | null;
  };
  /** Avisos para a interface (outra aba abriu só leitura; a dona soltou). */
  onMessage?: (msg: LockMessage) => void;
}

function defaultEnv(): Required<Pick<LockEnv, 'locks' | 'channel'>> {
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  return {
    locks: nav?.locks ?? null,
    channel: (name) => new BroadcastChannel(name),
  };
}

let tabSeq = 0;
const tabId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${++tabSeq}`;

/**
 * Tenta pegar a trava `novelo:<key>`. Nunca fica esperando outra aba: devolve na hora
 * (`readOnly: true` se ela já tem dono).
 */
export async function acquireTabLock(key: string, env: LockEnv = {}): Promise<TabLock> {
  const def = defaultEnv();
  const locks = env.locks === undefined ? def.locks : env.locks;
  const makeChannel = env.channel ?? def.channel;
  const name = `novelo:${key}`;
  const me = tabId();
  // a trava que esta mesma aba acabou de soltar ainda não saiu do navegador: espera (no máximo um pouco)
  const leaving = releasing.get(name);
  if (leaving) await Promise.race([leaving, new Promise((done) => setTimeout(done, OWN_RELEASE_WAIT_MS))]);
  let channel: ReturnType<typeof makeChannel> | null = null;
  try {
    channel = typeof BroadcastChannel !== 'undefined' || env.channel ? makeChannel(LOCK_CHANNEL) : null;
  } catch {
    channel = null;
  }
  let owner = false;
  let released = false;
  let releaseLock: (() => void) | null = null;
  let held: Promise<unknown> | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  let onHide: (() => void) | null = null;

  const post = (msg: LockMessage): void => {
    try {
      channel?.postMessage(msg);
    } catch {
      // canal fechado
    }
  };

  if (locks) {
    const tryLock = (): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        // resolve quando o navegador SOLTOU a trava (o fim do `request`); criada antes: o Node chama o callback
        // dentro do próprio `request` quando a trava está livre
        let gone: () => void = () => undefined;
        const out = new Promise<void>((done) => (gone = done));
        void locks
          .request(name, { ifAvailable: true }, (lock) => {
            if (!lock) {
              resolve(false);
              return undefined;
            }
            held = out;
            heldHere.set(name, out);
            resolve(true);
            // segura até `release` (a promessa devolvida mantém a trava)
            return new Promise<void>((done) => (releaseLock = done));
          })
          .catch(() => resolve(true))
          .finally(() => {
            if (heldHere.get(name) === out) heldHere.delete(name);
            gone();
          });
      });
    owner = await tryLock();
    // quem segura é ESTA aba (uma sessão que acabou de ficar velha — a abertura anterior, a reimportação — e solta
    // em seguida): espera ela soltar e tenta de novo uma vez, em vez de abrir somente leitura (W17, AMIGO-02)
    const mine = heldHere.get(name);
    if (!owner && mine) {
      await Promise.race([mine, new Promise((done) => setTimeout(done, OWN_HOLD_WAIT_MS))]);
      owner = await tryLock();
    }
  } else if (channel) {
    // sem Web Locks: pergunta pelo canal quem tem o projeto
    owner = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(true), PROBE_MS);
      const prev = channel?.onmessage ?? null;
      (channel as NonNullable<typeof channel>).onmessage = (ev: MessageEvent) => {
        const m = ev.data as LockMessage;
        if (m?.type === 'mine' && m.name === name && m.from !== me) {
          clearTimeout(timer);
          resolve(false);
        }
        prev?.(ev);
      };
      post({ type: 'who', name, from: me });
    });
  } else owner = true;

  if (channel) {
    channel.onmessage = (ev: MessageEvent) => {
      const m = ev.data as LockMessage;
      if (!m || m.name !== name || m.from === me || released) return;
      if (m.type === 'who' && owner) post({ type: 'mine', name, from: me });
      else if (m.type === 'readonly-opened' || m.type === 'released') {
        if (m.type === 'released' && poll !== null) {
          clearInterval(poll);
          poll = null;
        }
        env.onMessage?.(m);
      }
    };
  }
  if (!owner) post({ type: 'readonly-opened', name, from: me });

  const target = globalThis as {
    addEventListener?: Window['addEventListener'];
    removeEventListener?: Window['removeEventListener'];
  };
  if (owner && channel && typeof target.addEventListener === 'function') {
    // W17 (ROB-07): a janela dona FECHOU (sem Arquivo › Fechar): avisa as abas somente leitura já — o navegador solta
    // a trava sozinho, mas ninguém diria a elas que podem reabrir para editar
    onHide = () => post({ type: 'released', name, from: me });
    target.addEventListener('pagehide', onHide);
  }
  const query = locks?.query?.bind(locks);
  if (!owner && query) {
    // W17 (ROB-07): sem o aviso (a dona caiu, o PC da outra janela travou), a aba somente leitura confere de tempos em
    // tempos se a trava ficou livre — sem pedir a trava (não entra na fila de quem quer editar)
    poll = setInterval(() => {
      void query()
        .then((snap) => {
          if (released || poll === null) return;
          if ((snap.held ?? []).some((l) => l.name === name)) return;
          clearInterval(poll);
          poll = null;
          env.onMessage?.({ type: 'released', name, from: 'navegador' });
        })
        .catch(() => undefined);
    }, env.pollMs ?? RELEASE_POLL_MS);
  }

  return {
    name,
    readOnly: !owner,
    release() {
      if (released) return;
      released = true;
      if (poll !== null) clearInterval(poll);
      poll = null;
      if (onHide) target.removeEventListener?.('pagehide', onHide);
      if (owner) post({ type: 'released', name, from: me });
      if (owner && held) {
        const gone: Promise<unknown> = (held as Promise<unknown>).finally(() => {
          if (releasing.get(name) === gone) releasing.delete(name);
        });
        releasing.set(name, gone);
      }
      (releaseLock as (() => void) | null)?.();
      try {
        channel?.close();
      } catch {
        // já fechado
      }
    },
  };
}
