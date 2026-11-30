/**
 * Cliente da rota da publicação com 1 clique (`dev/deploy-route.ts`; conversa em `protocol.ts`). Os pedidos de escrita
 * levam o cabeçalho do editor (`X-VNbobo-Editor: 1`); o navegador manda o `Origin` sozinho (o `commit` exige). O plano
 * e o envio chegam em NDJSON (progresso em fluxo). O token só passa por `connect` — uma vez — e nunca volta.
 */
import { EDITOR_WRITE_HEADER, type DevRoot } from '../io/dev-source.ts';
import { readNdjson } from '../publish/client.ts';
import {
  DEPLOY_API,
  type CommitOutcome,
  type CommitStreamEvent,
  type ConnectRequest,
  type CredentialMeta,
  type DeployFailure,
  type DeploySettings,
  type DeployStatus,
  type PlanStreamEvent,
  type PublishFile,
} from './protocol.ts';
import { serverFetch } from '../app/host.ts';

export interface DeployLocation {
  readonly root: DevRoot;
  readonly id: string;
}

/** Erro com a frase e o "o que fazer" do servidor (`status` = HTTP). */
export class DeployFailureError extends Error {
  readonly failure: DeployFailure;
  readonly status: number;
  constructor(failure: DeployFailure, status: number) {
    super(failure.message);
    this.name = 'DeployFailureError';
    this.failure = failure;
    this.status = status;
  }
}

export interface DeployClient {
  settings(at: DeployLocation): Promise<DeploySettings>;
  saveSettings(at: DeployLocation, file: PublishFile): Promise<DeploySettings>;
  accounts(): Promise<CredentialMeta[]>;
  /** Confere o token na hospedagem e guarda no cofre deste PC; devolve só os metadados. */
  connect(req: ConnectRequest): Promise<CredentialMeta>;
  forget(account: string): Promise<void>;
  /** Gera o site e o plano; cada evento chega por `onEvent`. Resolve com o último (`planned`/`failed`/`refused`). */
  plan(at: DeployLocation, targetId: string, onEvent: (e: PlanStreamEvent) => void): Promise<PlanStreamEvent>;
  /** ENVIA o plano confirmado ("Publicar agora"). */
  commit(
    at: DeployLocation,
    planId: string,
    confirmName: string | null,
    onEvent: (e: CommitStreamEvent) => void,
  ): Promise<CommitOutcome>;
  status(at: DeployLocation): Promise<DeployStatus>;
}

const projectBase = (at: DeployLocation): string => `${DEPLOY_API}/${at.root}/${encodeURIComponent(at.id)}`;

const UNKNOWN: DeployFailure = {
  code: 'http',
  message: 'O servidor do VNbobo não respondeu como esperado.',
  whatToDo: 'Feche e abra o VNbobo de novo.',
};

/** A falha de uma resposta (JSON `{ code, message, whatToDo }` da rota, ou o texto). */
async function failureOf(r: Response): Promise<DeployFailure> {
  const text = await r.text().catch(() => '');
  try {
    const j = JSON.parse(text) as Partial<DeployFailure>;
    if (typeof j.message === 'string')
      return { code: j.code ?? `http.${r.status}`, message: j.message, whatToDo: j.whatToDo ?? '' };
  } catch {
    // texto simples
  }
  if (r.status === 404 && !text)
    return {
      code: 'http.404',
      message: 'O servidor do VNbobo não tem a publicação com 1 clique (versão antiga?).',
      whatToDo: 'Atualize o VNbobo.',
    };
  return { ...UNKNOWN, code: `http.${r.status}`, message: text || UNKNOWN.message };
}

export function createDeployClient(fetcher: typeof fetch = serverFetch): DeployClient {
  const send = (url: string, method: string, body?: unknown): Promise<Response> =>
    fetcher(url, {
      method,
      headers: { [EDITOR_WRITE_HEADER]: '1', 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  const json = async <T>(r: Response): Promise<T> => {
    if (!r.ok) throw new DeployFailureError(await failureOf(r), r.status);
    return (await r.json()) as T;
  };
  return {
    settings: async (at) => json<DeploySettings>(await fetcher(`${projectBase(at)}/settings`)),
    saveSettings: async (at, file) => json<DeploySettings>(await send(`${projectBase(at)}/settings`, 'POST', { file })),
    accounts: async () => json<CredentialMeta[]>(await fetcher(`${DEPLOY_API}/accounts`)),
    connect: async (req) => json<CredentialMeta>(await send(`${DEPLOY_API}/accounts`, 'POST', req)),
    async forget(account) {
      const r = await send(`${DEPLOY_API}/accounts/${account.split('/').map(encodeURIComponent).join('/')}`, 'DELETE');
      if (!r.ok) throw new DeployFailureError(await failureOf(r), r.status);
    },
    async plan(at, targetId, onEvent) {
      const r = await send(`${projectBase(at)}/plan`, 'POST', { target: targetId });
      if (!r.ok || !r.body) throw new DeployFailureError(await failureOf(r), r.status);
      let last: PlanStreamEvent | null = null;
      await readNdjson(r.body, (v) => {
        const e = v as PlanStreamEvent;
        if (e.t === 'planned' || e.t === 'failed' || e.t === 'refused') last = e;
        onEvent(e);
      });
      if (!last)
        throw new DeployFailureError(
          {
            code: 'plan.cut',
            message: 'A conferência parou sem terminar (o servidor do VNbobo foi fechado?).',
            whatToDo: 'Clique em Publicar de novo.',
          },
          0,
        );
      return last;
    },
    async commit(at, planId, confirmName, onEvent) {
      const r = await send(`${projectBase(at)}/commit`, 'POST', {
        planId,
        ...(confirmName !== null ? { confirmName } : {}),
      });
      if (!r.ok || !r.body) throw new DeployFailureError(await failureOf(r), r.status);
      let outcome: CommitOutcome | null = null;
      let failure: DeployFailure | null = null;
      let done: { siteUrl: string | null; live: boolean } | null = null;
      await readNdjson(r.body, (v) => {
        const e = v as CommitStreamEvent;
        if (e.type === 'failed') failure = { code: e.code, message: e.message, whatToDo: e.whatToDo };
        else if (e.type === 'done') done = { siteUrl: e.siteUrl, live: e.live };
        else if (e.type === 'recorded')
          outcome = {
            ok: true,
            targetId: e.targetId,
            siteUrl: e.siteUrl,
            live: e.live,
            at: e.last.at,
            ...(e.output ? { output: e.output } : {}),
            ...(e.note ? { note: e.note } : {}),
          };
        onEvent(e);
      });
      if (outcome) return outcome;
      const f: DeployFailure = failure ?? {
        code: 'commit.cut',
        message: done
          ? 'O envio terminou, mas o registro não chegou (o servidor do VNbobo foi fechado?).'
          : 'O envio parou sem terminar (o servidor do VNbobo foi fechado?).',
        whatToDo: 'Clique em Publicar de novo: o resumo mostra o que falta enviar.',
      };
      return { ok: false, targetId: '', siteUrl: null, live: false, at: null, failure: f };
    },
    status: async (at) => json<DeployStatus>(await fetcher(`${projectBase(at)}/status`)),
  };
}
