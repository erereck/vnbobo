/**
 * TRANSPORTE da atualização — o ÚNICO módulo da U1 com rede (contrato "sem rede", PLANO_F7 regra 2b;
 * `test/update-no-network.test.ts` confere). Só GET, SEM credencial nenhuma (nada de `Authorization`, cookie
 * ou dado do usuário: o único cabeçalho próprio é `User-Agent: VNbobo/<versão>`), com tempo-limite e teto de
 * bytes. Segue redirecionamento (o download das Releases do GitHub redireciona) conferindo CADA salto: em uso
 * real só `https:` (nunca desce para `http:`); em teste (`VITEST`/`VNBOBO_TEST`) só `http://127.0.0.1` — um
 * endereço de fora é recusado SEM fazer o pedido. Tudo o que chega é conferido depois por assinatura e sha256.
 */
import { isTestEnvironment, UPDATE_LIMITS, UPDATE_TIMING } from './config.ts';
import { UpdateError } from './errors.ts';
import { isAllowedUrl, type UrlPolicy } from './manifest.ts';

export interface GetOptions {
  /** Teto de bytes (passou = erro, o resto não é lido). */
  readonly maxBytes: number;
  /** Tempo-limite do pedido inteiro (manifesto). */
  readonly timeoutMs?: number;
  /** Sem chegar byte por este tempo = queda (partes grandes). */
  readonly idleMs?: number;
  /** Bytes recebidos até agora (para a barra de progresso). */
  readonly onProgress?: (received: number) => void;
  readonly signal?: AbortSignal;
}

export interface UpdateTransport {
  /** Política de endereços em uso (a validação do manifesto usa a mesma). */
  readonly policy: UrlPolicy;
  get(url: string, opts: GetOptions): Promise<Uint8Array>;
}

export interface TransportOptions {
  readonly userAgent: string;
  /** Ambiente (padrão `process.env`): define se é teste. */
  readonly env?: NodeJS.ProcessEnv;
  /** `fetch` injetável (testes de unidade do transporte). */
  readonly fetcher?: typeof fetch;
}

export function createUpdateTransport(opts: TransportOptions): UpdateTransport {
  const policy: UrlPolicy = { allowLoopback: isTestEnvironment(opts.env ?? process.env) };
  const doFetch = opts.fetcher ?? fetch;

  async function get(url: string, o: GetOptions): Promise<Uint8Array> {
    let current = url;
    for (let hop = 0; hop <= UPDATE_LIMITS.redirects; hop++) {
      if (!isAllowedUrl(current, policy))
        throw new UpdateError(
          'blocked-url',
          policy.allowLoopback
            ? 'Em teste, a atualização só fala com 127.0.0.1.'
            : 'Endereço de atualização recusado (só https).',
        );
      if (o.signal?.aborted) throw new UpdateError('network', 'Download cancelado.');
      const ctrl = new AbortController();
      const onAbort = (): void => ctrl.abort();
      o.signal?.addEventListener('abort', onAbort, { once: true });
      let timer: ReturnType<typeof setTimeout> | null = null;
      const arm = (ms: number): void => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => ctrl.abort(), ms);
      };
      arm(o.timeoutMs ?? o.idleMs ?? UPDATE_TIMING.manifestTimeoutMs);
      try {
        const init: RequestInit = {
          method: 'GET',
          redirect: 'manual',
          credentials: 'omit',
          cache: 'no-store',
          headers: { 'user-agent': opts.userAgent, accept: '*/*' },
          signal: ctrl.signal,
        };
        let res: Response;
        try {
          res = await doFetch(current, init);
        } catch {
          // a conexão reaproveitada que o servidor acabou de fechar (keep-alive) falha antes de qualquer byte: o GET
          // é idempotente — 1 nova tentativa na hora, nunca depois de tempo esgotado ou cancelamento
          if (ctrl.signal.aborted) throw new UpdateError('network', 'O endereço de atualização não respondeu.');
          try {
            res = await doFetch(current, init);
          } catch {
            throw new UpdateError('network', 'O endereço de atualização não respondeu.');
          }
        }
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          await res.body?.cancel().catch(() => undefined);
          if (!loc) throw new UpdateError('network', 'Resposta de atualização sem destino.');
          let next: string;
          try {
            next = new URL(loc, current).href;
          } catch {
            throw new UpdateError('blocked-url', 'Redirecionamento de atualização inválido.');
          }
          current = next;
          continue;
        }
        if (res.status !== 200) {
          await res.body?.cancel().catch(() => undefined);
          throw new UpdateError('network', `O endereço de atualização respondeu ${res.status}.`);
        }
        const declared = Number(res.headers.get('content-length') ?? NaN);
        if (Number.isFinite(declared) && declared > o.maxBytes) {
          await res.body?.cancel().catch(() => undefined);
          throw new UpdateError('too-big', 'O arquivo de atualização é maior que o esperado.');
        }
        return await readCapped(res, o, () => {
          if (o.idleMs) arm(o.idleMs);
        });
      } finally {
        if (timer) clearTimeout(timer);
        o.signal?.removeEventListener('abort', onAbort);
      }
    }
    throw new UpdateError('network', 'Redirecionamentos demais no endereço de atualização.');
  }

  return { policy, get };
}

async function readCapped(res: Response, o: GetOptions, onChunk: () => void): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      let step: ReadableStreamReadResult<Uint8Array>;
      try {
        step = await reader.read();
      } catch {
        throw new UpdateError('network', 'A conexão caiu no meio do download.');
      }
      if (step.done) break;
      received += step.value.byteLength;
      if (received > o.maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new UpdateError('too-big', 'O arquivo de atualização é maior que o esperado.');
      }
      chunks.push(step.value);
      onChunk();
      o.onProgress?.(received);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(received);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}
