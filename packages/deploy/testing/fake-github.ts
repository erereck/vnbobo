/**
 * GitHub REST FALSO (F7_DESENHO §17) em `127.0.0.1`: só as rotas que o VNbobo usa — `/user`, `/repos/{o}/{r}`,
 * `git/ref`, `git/trees` (recursiva), `git/blobs` (leitura; a criação é CONTADA: o critério é 0), `pages`
 * (GET/POST/PUT, `builds/latest` com o build simulado) —, com 401/403/404/409/422/429, o limite secundário simulado,
 * o cabeçalho de validade do token e contadores (`restCalls` sem as consultas de espera, `pagesPolls` à parte). Os
 * dados do git vêm de um `fakeGitRemote` (o mesmo repositório que recebe o push).
 *
 * D1 (marco 1, 17/10/2026).
 */
import { CANARY_TOKEN } from './canary.ts';
import type { FakeGitRemote } from './fake-git.ts';
import { sendJson, startFakeServer, tokenOf, type Exchange, type FakeFailures, type FakeHost } from './http.ts';

export interface FakeGitHubOptions {
  /** Único token aceito (padrão: `CANARY_TOKEN`). */
  readonly token?: string;
  readonly login?: string;
  readonly userId?: number;
  readonly private?: boolean;
  /** Plano pago (o Pages funciona em repositório privado). */
  readonly paidPlan?: boolean;
  /** O token pode gravar no repositório (`permissions.push`; padrão true). */
  readonly push?: boolean;
  /** Pages já ligado e em que modo; ausente = 404 em `GET …/pages`. */
  readonly pages?: { readonly buildType: 'legacy' | 'workflow'; readonly cname?: string | null };
  /** Validade devolvida em `github-authentication-token-expiration` (ISO). */
  readonly tokenExpiresAt?: string;
  /** Respostas forçadas por rota (`GET /user`, `POST /repos/{o}/{r}/pages`, `GET /repos/{o}/{r}/git/trees/{sha}`…). */
  readonly failures?: FakeFailures;
  /** Rotas que respondem com o LIMITE SECUNDÁRIO (403 + `retry-after: 60`). */
  readonly secondaryRateLimit?: readonly string[];
  /** As mensagens de erro ECOAM o cabeçalho `Authorization` recebido (prova do redator nas frases). */
  readonly echoCredentials?: boolean;
  /** Consultas `building` antes de `built` depois de cada envio (padrão 1). */
  readonly buildPolls?: number;
  /** O build do Pages falha. */
  readonly buildFails?: boolean;
  /**
   * W17 (codigo-04): o build do Pages "a partir de branch" (legacy) relê o domínio do arquivo `CNAME` da branch, como
   * o GitHub real — a branch sem o arquivo DESLIGA o domínio (`pages.cname = null`). Padrão: não (o de antes).
   */
  readonly cnameFromBranch?: boolean;
  /** O remoto git falso que serve `git/ref`, `git/trees` e `git/blobs` (e recebe o push). */
  readonly git?: FakeGitRemote;
}

/** GitHub REST falso. */
export interface FakeGitHub extends FakeHost {
  /** Chamadas REST, SEM as consultas de espera do Pages (contadas à parte). */
  readonly restCalls: number;
  readonly pagesPolls: number;
  /** Chamadas à API de blobs que CRIAM conteúdo (o critério é 0). */
  readonly blobCreates: number;
  /** Estado do Pages (null = não ligado). */
  readonly pages: { buildType: 'legacy' | 'workflow'; cname: string | null; httpsEnforced: boolean } | null;
  /** Zera os contadores (entre o 1º e o 2º envio de um teste). */
  resetCounters(): void;
}

const PAGES_POLL_ROUTE = 'GET /repos/{o}/{r}/pages/builds/latest';

/** O domínio do arquivo `CNAME` na raiz de um commit (1ª linha, minúsculo); sem o arquivo = `null`. */
async function branchCname(git: FakeGitRemote, commit: string): Promise<string | null> {
  const { entries } = await git.listTree(commit);
  const entry = entries.find((e) => e.type === 'blob' && e.path === 'CNAME');
  const obj = entry ? await git.readObject(entry.sha) : null;
  const domain = obj ? (obj.data.toString('utf8').split(/\r?\n/, 1)[0] ?? '').trim().toLowerCase() : '';
  return domain || null;
}

export async function fakeGitHub(options: FakeGitHubOptions = {}): Promise<FakeGitHub> {
  const token = options.token ?? CANARY_TOKEN;
  const git = options.git;
  const owner = git?.owner ?? 'fulano-teste';
  const repo = git?.repo ?? 'jogo-teste';
  const login = options.login ?? owner;
  let restCalls = 0;
  let pagesPolls = 0;
  let blobCreates = 0;
  let pages: FakeGitHub['pages'] = options.pages
    ? { buildType: options.pages.buildType, cname: options.pages.cname ?? null, httpsEnforced: false }
    : null;
  let lastBuilt: string | null = null;
  let buildingPolls = 0;

  const fail = (ex: Exchange, status: number, message: string, headers: Record<string, string> = {}): void => {
    const echo = options.echoCredentials ? ` (recebido: ${ex.req.headers.authorization ?? '-'})` : '';
    sendJson(
      ex.res,
      status,
      { message: `${message}${echo}`, documentation_url: 'https://docs.github.com/rest' },
      headers,
    );
  };

  const handler = async (ex: Exchange): Promise<void> => {
    const segs = ex.path.split('/').filter(Boolean).map(decodeURIComponent);
    // rota em forma de modelo, para falhas forçadas e contagem
    let route = `${ex.method} ${ex.path}`;
    if (segs[0] === 'repos' && segs.length >= 3) {
      const rest = segs.slice(3);
      let tail = rest.join('/');
      if (rest[0] === 'git' && rest[1] === 'ref') tail = `git/ref/heads/{b}`;
      else if (rest[0] === 'git' && rest[1] === 'trees') tail = 'git/trees/{sha}';
      else if (rest[0] === 'git' && rest[1] === 'blobs' && rest[2]) tail = 'git/blobs/{sha}';
      route = `${ex.method} /repos/{o}/{r}${tail ? `/${tail}` : ''}`;
    }
    if (route === PAGES_POLL_ROUTE) pagesPolls++;
    else restCalls++;
    if (tokenOf(ex.req.headers.authorization) !== token) return fail(ex, 401, 'Bad credentials');
    ex.authorized = true;
    const common: Record<string, string> = {
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': '4999',
      'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
    };
    if (options.tokenExpiresAt)
      common['github-authentication-token-expiration'] =
        `${options.tokenExpiresAt.slice(0, 10)} ${options.tokenExpiresAt.slice(11, 19)} UTC`;
    const forced = options.failures?.[route];
    if (forced) {
      const h: Record<string, string> = { ...common };
      if (forced === 429) h['retry-after'] = '120';
      return fail(ex, forced, `falha forçada (${forced})`, h);
    }
    if (options.secondaryRateLimit?.includes(route))
      return fail(
        ex,
        403,
        'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.',
        {
          ...common,
          'retry-after': '60',
        },
      );
    const ok = (body: unknown, status = 200): void => sendJson(ex.res, status, body, common);

    if (ex.method === 'GET' && ex.path === '/user') return ok({ login, id: options.userId ?? 4242, type: 'User' });
    if (segs[0] !== 'repos' || segs[1] !== owner || segs[2] !== repo) return fail(ex, 404, 'Not Found');
    const rest = segs.slice(3);
    const isPrivate = options.private === true;

    if (rest.length === 0 && ex.method === 'GET')
      return ok({
        name: repo,
        full_name: `${owner}/${repo}`,
        owner: { login: owner },
        private: isPrivate,
        visibility: isPrivate ? 'private' : 'public',
        default_branch: git?.branch ?? 'main',
        permissions: { admin: false, push: options.push ?? true, pull: true },
      });

    if (rest[0] === 'pages') {
      if (rest.length === 1) {
        if (ex.method === 'GET')
          return pages
            ? ok({
                build_type: pages.buildType,
                cname: pages.cname,
                https_enforced: pages.httpsEnforced,
                source: { branch: git?.branch ?? 'main', path: '/' },
                html_url: pages.cname ? `https://${pages.cname}/` : `https://${owner}.github.io/${repo}/`,
                status: 'built',
              })
            : fail(ex, 404, 'Not Found');
        if (ex.method === 'POST') {
          if (pages) return fail(ex, 409, 'GitHub Pages is already enabled.');
          if (isPrivate && !options.paidPlan)
            return fail(ex, 422, 'Your current plan does not support GitHub Pages for this repository.');
          const body = JSON.parse(ex.body.toString('utf8') || '{}') as { build_type?: string };
          pages = {
            buildType: body.build_type === 'workflow' ? 'workflow' : 'legacy',
            cname: null,
            httpsEnforced: false,
          };
          return ok({ build_type: pages.buildType, status: null }, 201);
        }
        if (ex.method === 'PUT') {
          if (!pages) return fail(ex, 404, 'Not Found');
          const body = JSON.parse(ex.body.toString('utf8') || '{}') as {
            cname?: string | null;
            https_enforced?: boolean;
          };
          if (body.cname !== undefined) pages.cname = body.cname;
          if (body.https_enforced !== undefined) pages.httpsEnforced = body.https_enforced;
          ex.res.writeHead(204, common);
          ex.res.end();
          return;
        }
      }
      if (rest[1] === 'builds' && rest[2] === 'latest' && ex.method === 'GET') {
        if (!pages) return fail(ex, 404, 'Not Found');
        const head = git ? await git.head() : null;
        if (!head) return fail(ex, 404, 'Not Found');
        if (options.buildFails)
          return ok({ status: 'errored', commit: head, error: { message: 'Page build failed.' } });
        if (head !== lastBuilt) {
          if (buildingPolls < (options.buildPolls ?? 1)) {
            buildingPolls++;
            return ok({ status: 'building', commit: head, error: { message: null } });
          }
          lastBuilt = head;
          buildingPolls = 0;
          if (options.cnameFromBranch && git && pages.buildType === 'legacy')
            pages.cname = await branchCname(git, head);
        }
        return ok({ status: 'built', commit: head, error: { message: null } });
      }
      return fail(ex, 404, 'Not Found');
    }

    if (rest[0] === 'git') {
      if (rest[1] === 'ref' && rest[2] === 'heads' && ex.method === 'GET') {
        const want = `refs/heads/${rest.slice(3).join('/')}`;
        const refs = git ? await git.refs() : {};
        if (Object.keys(refs).length === 0) return fail(ex, 409, 'Git Repository is empty.');
        const sha = refs[want];
        return sha ? ok({ ref: want, object: { sha, type: 'commit' } }) : fail(ex, 404, 'Not Found');
      }
      if (rest[1] === 'trees' && rest[2] && ex.method === 'GET') {
        if (!git) return fail(ex, 404, 'Not Found');
        let listing;
        try {
          listing = await git.listTree(rest[2]);
        } catch {
          return fail(ex, 404, 'Not Found');
        }
        const recursive = ex.query.get('recursive');
        const entries = recursive ? listing.entries : listing.entries.filter((e) => !e.path.includes('/'));
        return ok({
          sha: listing.root,
          truncated: false,
          tree: entries.map((e) => ({
            path: e.path,
            mode: e.type === 'tree' ? '040000' : '100644',
            type: e.type,
            sha: e.sha,
            ...(e.type === 'blob' ? { size: e.size } : {}),
          })),
        });
      }
      if (rest[1] === 'blobs') {
        if (ex.method === 'POST') {
          blobCreates++;
          return ok({ sha: '0'.repeat(40) }, 201);
        }
        if (rest[2] && ex.method === 'GET') {
          const o = git ? await git.readObject(rest[2]) : null;
          if (!o || o.type !== 'blob') return fail(ex, 404, 'Not Found');
          return ok({ sha: rest[2], size: o.data.length, encoding: 'base64', content: o.data.toString('base64') });
        }
      }
    }
    return fail(ex, 404, 'Not Found');
  };
  const server = await startFakeServer(handler);
  return {
    url: server.url,
    calls: server.calls,
    get restCalls() {
      return restCalls;
    },
    get pagesPolls() {
      return pagesPolls;
    },
    get blobCreates() {
      return blobCreates;
    },
    get pages() {
      return pages;
    },
    resetCounters() {
      restCalls = 0;
      pagesPolls = 0;
      blobCreates = 0;
    },
    close: () => server.close(),
  };
}
