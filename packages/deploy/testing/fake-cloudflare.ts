/**
 * Cloudflare FALSA (F7_DESENHO §6, §17) em `127.0.0.1`: Workers com arquivos estáticos — verificação do token, contas,
 * subdomínio `workers.dev`, configurações do script (etiquetas: sem `novelo` = `foreign`), SESSÃO de envio com o
 * manifesto (`buckets` só do que falta — por hash, guardado entre implantações), envio dos buckets (multipart base64,
 * `Bearer <jwt da sessão>`, `jwt` de conclusão no último), `PUT` do script (com ou sem código; `requireMainModule`
 * força a reserva) e o site no ar em `/_site/<script>/…`. Contadores: `uploadedFiles`; `issuedJwts` para o canário.
 *
 * D1 (marco 2, 17/10/2026).
 */
import { createHash, randomBytes } from 'node:crypto';
import { extname } from 'node:path';
import { CANARY_TOKEN } from './canary.ts';
import {
  parseMultipart,
  sendBytes,
  sendJson,
  startFakeServer,
  tokenOf,
  type Exchange,
  type FakeFailures,
  type FakeHost,
} from './http.ts';

export interface FakeCloudflareOptions {
  readonly token?: string;
  /** Id da conta (32 hex; padrão sintético). */
  readonly accountId?: string;
  readonly accountName?: string;
  /** Subdomínio `workers.dev` (`null` = ainda não criado: "crie uma vez no painel"). */
  readonly subdomain?: string | null;
  /** Scripts que já existem e NÃO são do VNbobo (`foreign`). */
  readonly foreignScripts?: readonly string[];
  /** W19: scripts que já existem com estas etiquetas (ex. `novelo`: publicado pelo VNbobo quando se chamava Novelo). */
  readonly taggedScripts?: Readonly<Record<string, readonly string[]>>;
  /** A API recusa o script sem código (força o Worker mínimo de reserva). */
  readonly requireMainModule?: boolean;
  /** Arquivos por bucket (padrão 50). */
  readonly bucketSize?: number;
  /** Derruba a conexão no N-ésimo envio de bucket (1 = o primeiro): queda de rede simulada. */
  readonly dropUpload?: number;
  readonly failures?: FakeFailures;
}

export interface FakeCloudflare extends FakeHost {
  /** Arquivos efetivamente recebidos (o critério do 2º envio sem mudança é 0). */
  readonly uploadedFiles: number;
  readonly accountId: string;
  /** `jwt` emitidos (sessão e conclusão) — o canário confere que nenhum sai em log/evento/erro. */
  readonly issuedJwts: readonly string[];
  /** Endereço do site no ar de um script (`<url>/_site/<script>/`). */
  siteUrl(script: string): string;
  /** Subdomínio `workers.dev` da conta falsa (`null` = ainda não criado). */
  readonly subdomain: string | null;
  /**
   * O endereço PÚBLICO que a hospedagem dá (`https://<script>.<subdomínio>.workers.dev/…`) servido por esta falsa
   * (`<url>/_site/<script>/…`); `null` = não é um endereço desta conta. Usado pelo `testDeployContext`.
   */
  resolveLive(url: string): string | null;
  /** O que está no ar: caminho → hash. */
  deployed(script: string): Readonly<Record<string, string>> | null;
  /** W19: as etiquetas gravadas no script (`null` = não existe). */
  scriptTags(script: string): readonly string[] | null;
  readonly scriptsWithCode: readonly string[];
  resetCounters(): void;
}

interface Script {
  tags: string[];
  manifest: Record<string, { hash: string; size: number }>;
  hasCode: boolean;
}

/** O hash do envio de estáticos (o mesmo do VNbobo — conferido nos testes). */
export const fakeAssetHash = (bytes: Uint8Array, path: string): string =>
  createHash('sha256')
    .update(Buffer.from(bytes).toString('base64') + extname(path).slice(1))
    .digest('hex')
    .slice(0, 32);

const fakeJwt = (kind: string): string =>
  `eyJ${Buffer.from(JSON.stringify({ k: kind })).toString('base64url')}.${randomBytes(18).toString('base64url')}.${randomBytes(18).toString('base64url')}`;

export async function fakeCloudflare(options: FakeCloudflareOptions = {}): Promise<FakeCloudflare> {
  const token = options.token ?? CANARY_TOKEN;
  const accountId = options.accountId ?? 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const subdomain = options.subdomain === undefined ? 'fulano-teste' : options.subdomain;
  const bucketSize = options.bucketSize ?? 50;
  const assets = new Map<string, { bytes: Buffer; type: string }>();
  const scripts = new Map<string, Script>();
  for (const s of options.foreignScripts ?? []) scripts.set(s, { tags: ['outro'], manifest: {}, hasCode: true });
  for (const [s, tags] of Object.entries(options.taggedScripts ?? {}))
    scripts.set(s, { tags: [...tags], manifest: {}, hasCode: false });
  const sessions = new Map<
    string,
    { manifest: Record<string, { hash: string; size: number }>; pending: Set<string> }
  >();
  const completions = new Map<string, Record<string, { hash: string; size: number }>>();
  const issuedJwts: string[] = [];
  let uploadedFiles = 0;
  let uploads = 0;
  const scriptsWithCode: string[] = [];
  const base = `/client/v4/accounts/${accountId}/workers`;

  const err = (ex: Exchange, status: number, code: number, message: string): void =>
    sendJson(ex.res, status, { success: false, errors: [{ code, message }], messages: [], result: null });
  const ok = (ex: Exchange, result: unknown, status = 200): void =>
    sendJson(ex.res, status, { success: true, errors: [], messages: [], result });

  const handler = async (ex: Exchange): Promise<void> => {
    // site no ar (sem credencial)
    const site = /^\/_site\/([^/]+)\/(.*)$/.exec(ex.path);
    if (site) {
      ex.authorized = !ex.req.headers.authorization;
      const s = scripts.get(site[1] ?? '');
      const p = `/${decodeURIComponent(site[2] || 'index.html')}`;
      const a = s?.manifest[p] ? assets.get(s.manifest[p].hash) : undefined;
      return a
        ? sendBytes(ex.res, 200, a.bytes, { 'content-type': a.type })
        : sendBytes(ex.res, 404, Buffer.from('404'));
    }
    const route = `${ex.method} ${ex.path.replace(accountId, '{id}').replace(/\/scripts\/[^/]+/, '/scripts/{name}')}`;
    const forced = options.failures?.[route];
    // envio de buckets: autenticado pelo jwt da SESSÃO
    if (ex.method === 'POST' && ex.path === `${base}/assets/upload`) {
      const jwt = tokenOf(ex.req.headers.authorization);
      const session = jwt ? sessions.get(jwt) : undefined;
      if (!session) return err(ex, 401, 10001, 'Unauthorized: invalid upload session token');
      ex.authorized = true;
      uploads++;
      if (options.dropUpload === uploads) {
        ex.res.destroy();
        return;
      }
      if (forced) return err(ex, forced, 10000, 'falha forçada');
      for (const part of parseMultipart(ex.req.headers['content-type'], ex.body)) {
        if (!session.pending.has(part.name)) continue;
        const bytes =
          ex.query.get('base64') === 'true' ? Buffer.from(part.body.toString('latin1'), 'base64') : part.body;
        const path = Object.keys(session.manifest).find((k) => session.manifest[k]?.hash === part.name) ?? '';
        if (fakeAssetHash(bytes, path) !== part.name) return err(ex, 400, 10002, `hash does not match: ${part.name}`);
        assets.set(part.name, { bytes, type: part.type ?? 'application/octet-stream' });
        session.pending.delete(part.name);
        uploadedFiles++;
      }
      if (session.pending.size === 0) {
        const done = fakeJwt('completion');
        issuedJwts.push(done);
        completions.set(done, session.manifest);
        return ok(ex, { jwt: done }, 201);
      }
      return ok(ex, {});
    }
    if (tokenOf(ex.req.headers.authorization) !== token) return err(ex, 401, 10000, 'Authentication error');
    ex.authorized = true;
    if (forced) return err(ex, forced, 10000, `falha forçada (${forced})`);

    if (ex.method === 'GET' && ex.path === '/client/v4/user/tokens/verify')
      return ok(ex, { id: 'tok-falso', status: 'active', expires_on: null });
    if (ex.method === 'GET' && ex.path === '/client/v4/accounts')
      return ok(ex, [{ id: accountId, name: options.accountName ?? 'Conta de teste' }]);
    if (!ex.path.startsWith(base)) return err(ex, 404, 7003, 'Could not route');
    const rest = ex.path.slice(base.length);
    if (ex.method === 'GET' && rest === '/scripts')
      return ok(
        ex,
        [...scripts.keys()].map((id) => ({ id })),
      );
    if (ex.method === 'GET' && rest === '/subdomain')
      return subdomain ? ok(ex, { subdomain }) : err(ex, 404, 10007, 'workers.api.error.subdomain_not_found');
    const m = /^\/scripts\/([^/]+)(\/.*)?$/.exec(rest);
    if (!m) return err(ex, 404, 7003, 'Could not route');
    const name = decodeURIComponent(m[1] ?? '');
    const sub = m[2] ?? '';
    if (ex.method === 'GET' && sub === '/settings') {
      const s = scripts.get(name);
      return s
        ? ok(ex, { tags: s.tags, compatibility_date: '2026-10-01' })
        : err(ex, 404, 10007, 'workers.api.error.script_not_found');
    }
    if (ex.method === 'POST' && sub === '/assets-upload-session') {
      const body = JSON.parse(ex.body.toString('utf8') || '{}') as {
        manifest?: Record<string, { hash: string; size: number }>;
      };
      const manifest = body.manifest ?? {};
      const missing = [...new Set(Object.values(manifest).map((v) => v.hash))].filter((h) => !assets.has(h));
      const jwt = fakeJwt('session');
      issuedJwts.push(jwt);
      sessions.set(jwt, { manifest, pending: new Set(missing) });
      const buckets: string[][] = [];
      for (let i = 0; i < missing.length; i += bucketSize) buckets.push(missing.slice(i, i + bucketSize));
      if (!missing.length) completions.set(jwt, manifest);
      return ok(ex, { jwt, buckets });
    }
    if (ex.method === 'PUT' && sub === '') {
      const parts = parseMultipart(ex.req.headers['content-type'], ex.body);
      const metaPart = parts.find((p) => p.name === 'metadata');
      const meta = JSON.parse(metaPart?.body.toString('utf8') ?? '{}') as {
        main_module?: string;
        tags?: string[];
        assets?: { jwt?: string };
      };
      if (options.requireMainModule && !meta.main_module)
        return err(ex, 400, 10021, 'No such module: main_module is required');
      const manifest = meta.assets?.jwt ? completions.get(meta.assets.jwt) : undefined;
      if (!manifest) return err(ex, 400, 10200, 'invalid assets completion token');
      if (meta.main_module && !parts.some((p) => p.name === meta.main_module))
        return err(ex, 400, 10021, 'main_module part missing');
      const hasCode = Boolean(meta.main_module);
      scripts.set(name, { tags: meta.tags ?? [], manifest, hasCode });
      if (hasCode) scriptsWithCode.push(name);
      return ok(ex, { id: name, etag: randomBytes(8).toString('hex') });
    }
    if (ex.method === 'POST' && sub === '/subdomain') return ok(ex, { enabled: true });
    return err(ex, 404, 7003, 'Could not route');
  };
  const server = await startFakeServer(handler);
  return {
    url: server.url,
    calls: server.calls,
    accountId,
    issuedJwts,
    scriptsWithCode,
    get uploadedFiles() {
      return uploadedFiles;
    },
    siteUrl: (script) => `${server.url}/_site/${script}/`,
    subdomain,
    resolveLive: (url) => {
      if (!subdomain) return null;
      let u: URL;
      try {
        u = new URL(url);
      } catch {
        return null;
      }
      const suffix = `.${subdomain}.workers.dev`;
      if (u.protocol !== 'https:' || !u.hostname.endsWith(suffix)) return null;
      const script = u.hostname.slice(0, -suffix.length);
      if (!script || script.includes('.')) return null;
      return `${server.url}/_site/${script}${u.pathname}${u.search}`;
    },
    deployed: (script) => {
      const s = scripts.get(script);
      if (!s) return null;
      return Object.fromEntries(Object.entries(s.manifest).map(([p, v]) => [p.slice(1), v.hash]));
    },
    scriptTags: (script) => scripts.get(script)?.tags ?? null,
    resetCounters() {
      uploadedFiles = 0;
    },
    close: () => server.close(),
  };
}
