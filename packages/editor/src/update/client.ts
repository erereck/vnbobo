/**
 * Cliente da rota de atualização (`src/update/protocol.ts`) na página. Só fala com o PRÓPRIO servidor local
 * (`/__vnbobo/update/…`, endereço relativo); os pedidos de escrita levam `X-VNbobo-Editor: 1` (a guarda do
 * servidor). Nunca lança: rota ausente (repositório antigo, servidor fora do ar durante o reinício) = `null`, e a
 * página fica em silêncio.
 */
import { UPDATE_BASE, type UpdateStartReply, type UpdateStatus } from './protocol.ts';
import { hasServer, NO_SERVER_TEXT } from '../app/host.ts';

export interface UpdateClient {
  status(): Promise<UpdateStatus | null>;
  check(): Promise<UpdateStatus | null>;
  apply(): Promise<UpdateStartReply | null>;
  rollback(): Promise<UpdateStartReply | null>;
  settings(enabled: boolean): Promise<UpdateStatus | null>;
}

const isStatus = (v: unknown): v is UpdateStatus =>
  typeof v === 'object' &&
  v !== null &&
  ((v as UpdateStatus).mode === 'portable' || (v as UpdateStatus).mode === 'repo');

/**
 * W19 (rename): a rota de ANTES do rename. "Voltar à versão anterior" pode levar a uma versão de quando o VNbobo se
 * chamava Novelo — o servidor que volta só conhece `/__novelo/update/…`, e a página que espera por ele (esta) pergunta a
 * versão também por lá (só a LEITURA do status; nada é gravado pela rota antiga).
 */
export const LEGACY_UPDATE_BASE = UPDATE_BASE.replace(/^\/__vnbobo\//, '/__novelo/');

export function createUpdateClient(
  // W20: sem o servidor (editor como site) recusa na hora, sem pedido de rede (o `serverFetch` de `app/host.ts`; aqui
  // escrito no lugar — o contrato "sem rede" deste pasta só aceita o `fetch` neste arquivo)
  fetcher: typeof fetch = (...a) => (hasServer() ? fetch(...a) : Promise.reject(new TypeError(NO_SERVER_TEXT))),
  base = UPDATE_BASE,
  legacyBase: string | null = base === UPDATE_BASE ? LEGACY_UPDATE_BASE : null,
): UpdateClient {
  async function call(path: string, init?: RequestInit, at: string = base): Promise<unknown> {
    try {
      const res = await fetcher(`${at}/${path}`, { cache: 'no-store', ...init });
      if (!(res.headers.get('content-type') ?? '').startsWith('application/json')) return null;
      return (await res.json()) as unknown;
    } catch {
      return null;
    }
  }
  const post = (path: string, body?: unknown): Promise<unknown> =>
    call(path, {
      method: 'POST',
      headers: { 'X-VNbobo-Editor': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  const asStatus = (v: unknown): UpdateStatus | null => (isStatus(v) ? v : null);
  const asReply = (v: unknown): UpdateStartReply | null =>
    typeof v === 'object' && v !== null && isStatus((v as UpdateStartReply).status) ? (v as UpdateStartReply) : null;
  return {
    status: async () =>
      asStatus(await call('status')) ??
      (legacyBase !== null ? asStatus(await call('status', undefined, legacyBase)) : null),
    check: async () => asStatus(await post('check')),
    apply: async () => asReply(await post('apply')),
    rollback: async () => asReply(await post('rollback')),
    settings: async (enabled) => {
      const v = await post('settings', { enabled });
      return asStatus(v) ?? asReply(v)?.status ?? null;
    },
  };
}
