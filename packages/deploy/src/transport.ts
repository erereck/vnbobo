/**
 * Transporte (F7_DESENHO §5): o ÚNICO módulo de `@vnbobo/deploy/src` com rede. Contrato "sem rede" (PLANO_F7 regra
 * 2b, `test/no-network.test.ts`): nenhum outro módulo do caminho de publicação importa `node:http(s)`, `node:net`,
 * `node:tls`, `node:http2`, `undici` nem chama o `fetch` global.
 *
 * - hosts FIXOS por hospedagem (`TRANSPORT_HOSTS`), no código — nunca do `publish.json` nem de variável de ambiente;
 *   só `https:` na porta padrão, sem usuário/senha na URL;
 * - em TESTE (`VITEST`/`VNBOBO_TEST` no ambiente do processo OU no `env` passado) o transporte só existe com uma base
 *   `http://127.0.0.1:<porta>` INJETADA (`loopbackBase`, uma hospedagem falsa): a URL real é conferida contra a lista
 *   e só a ORIGEM é trocada. Fora de teste, `loopbackBase` é recusada;
 * - `redirect: 'manual'`: segue (até 5) só no mesmo host e esquema; outro host = erro (`transport.redirect`);
 * - autenticação só por cabeçalho (nunca na URL); o valor do cabeçalho `authorization` (e a parte depois do esquema)
 *   entra no redator na hora; erros de rede saem redigidos;
 * - a conferência "no ar" (`siteUrl`, qualquer domínio) usa `createLiveClient` — SEM credencial (recusa o cabeçalho).
 *
 * S0: tipos e `TRANSPORT_HOSTS`. D1 (marco 1, 17/10/2026): `createTransport`, `createLiveClient`.
 */
import { DeployError, deployError, networkError } from './errors.ts';
import { isTestEnvironment } from './guards.ts';
import type { HostId, Redactor } from './types.ts';

/** Hosts permitidos por hospedagem (F7_DESENHO §5). */
export const TRANSPORT_HOSTS: Readonly<Record<HostId, readonly string[]>> = {
  github: ['api.github.com', 'github.com'],
  cloudflare: ['api.cloudflare.com'],
  vercel: ['api.vercel.com'],
};

export type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface TransportRequest {
  readonly method: HttpMethod;
  /** URL absoluta num host de `TRANSPORT_HOSTS[host]` (em teste: na `loopbackBase`). */
  readonly url: string;
  /** Nomes em minúsculas. `authorization` entra no redator na hora. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Corpo; o pack do git vai em FLUXO (`AsyncIterable`). */
  readonly body?: string | Uint8Array | AsyncIterable<Uint8Array>;
  readonly signal?: AbortSignal;
  /** Progresso do envio do corpo (bytes enviados). */
  readonly onSent?: (bytes: number) => void;
}

export interface TransportResponse {
  readonly status: number;
  /** Nomes em minúsculas. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
}

export interface Transport {
  readonly host: HostId;
  request(req: TransportRequest): Promise<TransportResponse>;
}

export interface TransportOptions {
  readonly redactor: Redactor;
  /**
   * SÓ testes: `http://127.0.0.1:<porta>` de uma hospedagem falsa (`@vnbobo/deploy/testing`) — uma base para todos os
   * hosts da hospedagem, ou uma por host (`{ 'api.github.com': …, 'github.com': … }`). Outra base = recusa.
   */
  readonly loopbackBase?: string | Readonly<Record<string, string>>;
  /** Ambiente lido para a guarda de teste (padrão: `process.env`; a do processo vale SEMPRE). */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** `User-Agent` (padrão `VNbobo/<versão>`). */
  readonly userAgent?: string;
}

/** `User-Agent` padrão (o GitHub exige um). */
export const DEFAULT_USER_AGENT = 'VNbobo/0.0.0 (+publicar)';

type FetchBody = NonNullable<RequestInit['body']>;

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

const isTesting = (env?: Readonly<Record<string, string | undefined>>): boolean =>
  isTestEnvironment(process.env) || (env !== undefined && isTestEnvironment(env));

/** Base de teste válida: `http://127.0.0.1:<porta>` sem caminho. */
function loopbackOrigin(redactor: Redactor, base: string): string {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    throw deployError(redactor, 'transport.loopback', 'Base de teste inválida.', 'Use a url da hospedagem falsa.');
  }
  if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || !u.port || (u.pathname !== '/' && u.pathname !== ''))
    throw deployError(
      redactor,
      'transport.loopback',
      'Em teste o transporte só fala com http://127.0.0.1:<porta> (uma hospedagem falsa).',
      'Use a url de @vnbobo/deploy/testing.',
    );
  return u.origin;
}

function lowerHeaders(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => {
    out[k.toLowerCase()] = v;
  });
  return out;
}

/** Corpo do `fetch`: `AsyncIterable` vira `ReadableStream` (com progresso); o resto vai como está. */
function toBody(
  body: TransportRequest['body'],
  onSent?: (bytes: number) => void,
): { body?: FetchBody; streamed: boolean } {
  if (body === undefined) return { streamed: false };
  if (typeof body === 'string') {
    onSent?.(Buffer.byteLength(body));
    return { body, streamed: false };
  }
  if (body instanceof Uint8Array) {
    onSent?.(body.length);
    return { body: body as unknown as FetchBody, streamed: false };
  }
  const it = body[Symbol.asyncIterator]();
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const r = await it.next();
      if (r.done) {
        controller.close();
        return;
      }
      sent += r.value.length;
      onSent?.(sent);
      controller.enqueue(r.value);
    },
    async cancel() {
      await it.return?.();
    },
  });
  return { body: stream as unknown as FetchBody, streamed: true };
}

/** Cliente de UMA hospedagem, preso aos hosts dela. */
export function createTransport(host: HostId, options: TransportOptions): Transport {
  const { redactor } = options;
  const allowed = TRANSPORT_HOSTS[host];
  if (!allowed)
    throw deployError(redactor, 'transport.host', 'Hospedagem desconhecida.', 'Escolha GitHub, Cloudflare ou Vercel.');
  const testing = isTesting(options.env);
  let bases: Map<string, string> | null = null;
  if (options.loopbackBase !== undefined) {
    if (!testing)
      throw deployError(
        redactor,
        'transport.loopbackOutsideTest',
        'Endereço de hospedagem falsa usado fora de um teste.',
        'Tire loopbackBase: fora de teste o VNbobo só fala com as hospedagens de verdade.',
      );
    bases = new Map();
    const lb = options.loopbackBase;
    const entries: [string, string][] =
      typeof lb === 'string' ? allowed.map((h) => [h, lb]) : Object.entries(lb).map(([h, b]) => [h, b]);
    for (const [h, b] of entries) {
      if (!allowed.includes(h))
        throw deployError(redactor, 'transport.host', `Host ${h} não pertence a esta hospedagem.`, 'Confira o teste.');
      bases.set(h, loopbackOrigin(redactor, b));
    }
  } else if (testing)
    throw deployError(
      redactor,
      'transport.testRefused',
      'Em teste o transporte real é recusado: nenhuma publicação de verdade sai de um teste.',
      'Injete uma hospedagem falsa (loopbackBase de @vnbobo/deploy/testing).',
    );
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  /** Confere a URL lógica (host real) e devolve a URL que o fetch usa. */
  const resolveUrl = (logical: URL): string => {
    if (logical.protocol !== 'https:' || logical.port !== '' || logical.username || logical.password)
      throw deployError(
        redactor,
        'transport.url',
        'Endereço recusado: só https na porta padrão, sem usuário ou senha.',
        'Avise quem cuida do VNbobo.',
      );
    if (!allowed.includes(logical.hostname))
      throw deployError(
        redactor,
        'transport.host',
        `O VNbobo não fala com ${logical.hostname} (fora da lista fixa desta hospedagem).`,
        'Avise quem cuida do VNbobo.',
      );
    if (!bases) return logical.href;
    const base = bases.get(logical.hostname);
    if (!base)
      throw deployError(
        redactor,
        'transport.host',
        `Sem hospedagem falsa para ${logical.hostname}.`,
        'Confira o teste.',
      );
    return `${base}${logical.pathname}${logical.search}`;
  };

  /** Uma `Location` (relativa, real ou da base de teste) como URL LÓGICA. */
  const logicalLocation = (location: string, current: URL): URL => {
    const next = new URL(location, current);
    if (bases) {
      for (const [h, origin] of bases)
        if (next.origin === origin) return new URL(`https://${h}${next.pathname}${next.search}`);
    }
    return next;
  };

  return {
    host,
    async request(req) {
      const headers: Record<string, string> = { 'user-agent': userAgent };
      for (const [k, v] of Object.entries(req.headers ?? {})) headers[k.toLowerCase()] = v;
      const auth = headers.authorization;
      if (auth !== undefined) {
        redactor.add(auth);
        const sp = auth.indexOf(' ');
        if (sp > 0) redactor.add(auth.slice(sp + 1));
      }
      let logical: URL;
      try {
        logical = new URL(req.url);
      } catch {
        throw deployError(redactor, 'transport.url', 'Endereço inválido.', 'Avise quem cuida do VNbobo.');
      }
      let method: HttpMethod = req.method;
      let payload = toBody(req.body, req.onSent);
      for (let hop = 0; ; hop++) {
        const actual = resolveUrl(logical);
        let res: Response;
        const send = (): Promise<Response> =>
          fetch(actual, {
            method,
            headers,
            redirect: 'manual',
            ...(payload.body !== undefined ? { body: payload.body } : {}),
            ...(payload.streamed ? { duplex: 'half' as const } : {}),
            ...(req.signal ? { signal: req.signal } : {}),
          } as RequestInit);
        try {
          try {
            res = await send();
          } catch (first) {
            // GET/HEAD sem corpo: uma nova tentativa (conexão reaproveitada que o servidor já tinha fechado)
            if ((method !== 'GET' && method !== 'HEAD') || req.signal?.aborted) throw first;
            res = await send();
          }
        } catch (e) {
          if (e instanceof DeployError) throw e;
          if (req.signal?.aborted)
            throw deployError(redactor, 'aborted', 'A publicação foi cancelada.', 'Publique de novo quando quiser.');
          throw networkError(redactor, logical.hostname, e);
        }
        const location = res.headers.get('location');
        if (REDIRECTS.has(res.status) && location) {
          await res.body?.cancel();
          const next = logicalLocation(location, logical);
          if (next.protocol !== logical.protocol || next.hostname !== logical.hostname)
            throw deployError(
              redactor,
              'transport.redirect',
              `${logical.hostname} tentou mandar o VNbobo para outro endereço (${next.hostname}) — recusado.`,
              'Avise quem cuida do VNbobo; nada foi enviado para o outro endereço.',
            );
          if (hop >= MAX_REDIRECTS)
            throw deployError(redactor, 'transport.redirect', 'Redirecionamentos demais.', 'Tente de novo mais tarde.');
          if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
            method = 'GET';
            payload = { streamed: false };
          } else if (payload.streamed)
            throw deployError(
              redactor,
              'transport.redirect',
              'A hospedagem pediu para reenviar um envio em fluxo em outro endereço.',
              'Publique de novo.',
            );
          logical = next;
          continue;
        }
        let body: Uint8Array;
        try {
          body = new Uint8Array(await res.arrayBuffer());
        } catch (e) {
          throw networkError(redactor, logical.hostname, e);
        }
        return { status: res.status, headers: lowerHeaders(res.headers), body };
      }
    },
  };
}

/** Cliente SEM credencial para conferir o site no ar (qualquer domínio; recusa cabeçalho `authorization`). */
export interface LiveClient {
  get(url: string, options?: { readonly signal?: AbortSignal }): Promise<TransportResponse>;
}

/**
 * Cliente da conferência "no ar": GET sem credencial, `no-cache`, segue até 5 redirecionamentos `https:` (o site pode
 * ir para o domínio próprio). Em TESTE só fala com `http://127.0.0.1` (o site falso).
 */
export function createLiveClient(options: Omit<TransportOptions, 'redactor'> = {}): LiveClient {
  const testing = isTesting(options.env);
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const check = (u: URL): void => {
    const ok = testing
      ? u.protocol === 'http:' && u.hostname === '127.0.0.1'
      : u.protocol === 'https:' && !u.username && !u.password;
    if (!ok)
      throw new DeployError(
        'live.url',
        testing
          ? 'Em teste a conferência "no ar" só fala com o site falso (http://127.0.0.1).'
          : 'O endereço do site precisa começar com https://.',
        'Confira o Endereço do site.',
      );
  };
  return {
    async get(url, opts = {}) {
      let u = new URL(url);
      for (let hop = 0; ; hop++) {
        check(u);
        let res: Response;
        const send = (): Promise<Response> =>
          fetch(u.href, {
            method: 'GET',
            headers: { 'user-agent': userAgent, 'cache-control': 'no-cache', pragma: 'no-cache' },
            redirect: 'manual',
            ...(opts.signal ? { signal: opts.signal } : {}),
          });
        try {
          res = await send().catch(() => send());
        } catch (e) {
          throw networkError(null, u.hostname, e);
        }
        const location = res.headers.get('location');
        if (REDIRECTS.has(res.status) && location && hop < MAX_REDIRECTS) {
          await res.body?.cancel();
          u = new URL(location, u);
          continue;
        }
        return {
          status: res.status,
          headers: lowerHeaders(res.headers),
          body: new Uint8Array(await res.arrayBuffer()),
        };
      }
    },
  };
}
