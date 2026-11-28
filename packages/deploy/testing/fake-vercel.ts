/**
 * Vercel FALSA (F7_DESENHO §7, §17) em `127.0.0.1`: `/v2/user`, `/v9/projects/{nome}` (com framework ou repositório =
 * `foreign`), a última implantação de produção e a árvore de arquivos dela, `POST /v2/files` (`x-vercel-digest`
 * conferido), `POST /v13/deployments` (com `missing_files`; o limite de 100 MB do plano grátis também é cobrado),
 * `GET /v13/deployments/{id}` (QUEUED → READY) e o site no ar em `/_site/<projeto>/…`. Contador `uploadedFiles`.
 *
 * D1 (marco 2, 17/10/2026).
 */
import { createHash, randomBytes } from 'node:crypto';
import { CANARY_TOKEN } from './canary.ts';
import {
  sendBytes,
  sendJson,
  startFakeServer,
  tokenOf,
  type Exchange,
  type FakeFailures,
  type FakeHost,
} from './http.ts';

export interface FakeVercelOptions {
  readonly token?: string;
  readonly user?: string;
  /** Projetos que já existem e NÃO são do VNbobo (framework definido, ligados a um repositório). */
  readonly foreignProjects?: readonly string[];
  /** Consultas QUEUED antes de READY (padrão 1). */
  readonly readyAfterPolls?: number;
  /** "Esquece" estes sha1 depois de recebidos (força o `missing_files`). */
  readonly forgetUploads?: number;
  /** Derruba a conexão no N-ésimo `POST /v2/files` (1 = o primeiro): queda de rede simulada. */
  readonly dropUpload?: number;
  readonly failures?: FakeFailures;
}

export interface FakeVercel extends FakeHost {
  readonly uploadedFiles: number;
  siteUrl(project: string): string;
  /**
   * O domínio de produção que a API informa (`https://<projeto>.vercel.app/…`) servido por esta falsa
   * (`<url>/_site/<projeto>/…`); `null` = não é desta conta. Usado pelo `testDeployContext`.
   */
  resolveLive(url: string): string | null;
  deployed(project: string): Readonly<Record<string, string>> | null;
  readonly deployments: number;
  resetCounters(): void;
}

interface Deployment {
  id: string;
  project: string;
  files: { file: string; sha: string; size: number }[];
  polls: number;
  ready: boolean;
}

export async function fakeVercel(options: FakeVercelOptions = {}): Promise<FakeVercel> {
  const token = options.token ?? CANARY_TOKEN;
  const user = options.user ?? 'fulano-teste';
  const files = new Map<string, Buffer>();
  const projects = new Map<
    string,
    { id: string; framework: string | null; link: unknown; production: string | null }
  >();
  for (const p of options.foreignProjects ?? [])
    projects.set(p, { id: `prj_${p}`, framework: 'nextjs', link: { type: 'github', repo: p }, production: null });
  const deployments = new Map<string, Deployment>();
  let uploadedFiles = 0;
  let forget = options.forgetUploads ?? 0;
  let deploymentCount = 0;
  let fileCalls = 0;

  const err = (
    ex: Exchange,
    status: number,
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ): void => sendJson(ex.res, status, { error: { code, message, ...extra } });

  const handler = async (ex: Exchange): Promise<void> => {
    const site = /^\/_site\/([^/]+)\/(.*)$/.exec(ex.path);
    if (site) {
      ex.authorized = !ex.req.headers.authorization;
      const p = projects.get(site[1] ?? '');
      const d = p?.production ? deployments.get(p.production) : undefined;
      const f = d?.files.find((x) => x.file === decodeURIComponent(site[2] || 'index.html'));
      const bytes = f ? files.get(f.sha) : undefined;
      return bytes ? sendBytes(ex.res, 200, bytes) : sendBytes(ex.res, 404, Buffer.from('404'));
    }
    if (tokenOf(ex.req.headers.authorization) !== token) return err(ex, 403, 'forbidden', 'Not authorized');
    ex.authorized = true;
    const route = `${ex.method} ${ex.path.replace(/\/(v\d+\/(?:projects|deployments))\/[^/]+/, '/$1/{id}')}`;
    const forced = options.failures?.[route];
    if (forced) return err(ex, forced, 'forced', `falha forçada (${forced})`);

    if (ex.method === 'GET' && ex.path === '/v2/user')
      return sendJson(ex.res, 200, { user: { id: 'usr_teste', username: user, email: `${user}@exemplo.invalid` } });
    let m = /^\/v9\/projects\/([^/]+)$/.exec(ex.path);
    if (m && ex.method === 'GET') {
      const name = decodeURIComponent(m[1] ?? '');
      const p = projects.get(name);
      // com produção no ar, a API informa o domínio dela (`targets.production.alias`) — é dele que o VNbobo baixa
      const production = p?.production ? { production: { alias: [`${name}.vercel.app`], readyState: 'READY' } } : {};
      return p
        ? sendJson(ex.res, 200, {
            id: p.id,
            name,
            framework: p.framework,
            ...(p.link ? { link: p.link } : {}),
            targets: production,
          })
        : err(ex, 404, 'not_found', 'Project not found');
    }
    if (ex.method === 'GET' && ex.path === '/v6/deployments') {
      const pid = ex.query.get('projectId');
      const p = [...projects.values()].find((x) => x.id === pid);
      const d = p?.production ? deployments.get(p.production) : undefined;
      return sendJson(ex.res, 200, { deployments: d ? [{ uid: d.id, readyState: 'READY' }] : [] });
    }
    m = /^\/v6\/deployments\/([^/]+)\/files$/.exec(ex.path);
    if (m && ex.method === 'GET') {
      const d = deployments.get(decodeURIComponent(m[1] ?? ''));
      if (!d) return err(ex, 404, 'not_found', 'Deployment not found');
      type Node = { name: string; type: string; uid?: string; children?: Node[] };
      const rootNodes: Node[] = [];
      for (const f of d.files) {
        const parts = f.file.split('/');
        let level = rootNodes;
        for (const dir of parts.slice(0, -1)) {
          let n = level.find((x) => x.name === dir && x.type === 'directory');
          if (!n) {
            n = { name: dir, type: 'directory', children: [] };
            level.push(n);
          }
          level = n.children as Node[];
        }
        level.push({ name: parts[parts.length - 1] ?? '', type: 'file', uid: f.sha });
      }
      return sendJson(ex.res, 200, rootNodes);
    }
    if (ex.method === 'POST' && ex.path === '/v2/files') {
      fileCalls++;
      if (options.dropUpload === fileCalls) {
        ex.res.destroy();
        return;
      }
      const digest = String(ex.req.headers['x-vercel-digest'] ?? '');
      if (createHash('sha1').update(ex.body).digest('hex') !== digest)
        return err(ex, 400, 'invalid_digest', 'x-vercel-digest does not match');
      if (forget > 0) forget--;
      else files.set(digest, ex.body);
      uploadedFiles++;
      return sendJson(ex.res, 200, {});
    }
    if (ex.method === 'POST' && ex.path === '/v13/deployments') {
      const body = JSON.parse(ex.body.toString('utf8') || '{}') as {
        name?: string;
        files?: { file: string; sha: string; size: number }[];
        target?: string;
      };
      const list = body.files ?? [];
      const missing = [...new Set(list.map((f) => f.sha))].filter((s) => !files.has(s));
      if (missing.length) return err(ex, 400, 'missing_files', 'Missing files', { missing });
      const total = list.reduce((s, f) => s + f.size, 0);
      if (total > 100 * 1000 * 1000) return err(ex, 400, 'too_big', 'Deployment exceeds the Hobby limit');
      const name = body.name ?? 'sem-nome';
      let p = projects.get(name);
      if (!p) {
        p = { id: `prj_${randomBytes(6).toString('hex')}`, framework: null, link: null, production: null };
        projects.set(name, p);
      }
      const id = `dpl_${randomBytes(8).toString('hex')}`;
      deployments.set(id, { id, project: name, files: list, polls: 0, ready: false });
      deploymentCount++;
      return sendJson(ex.res, 200, { id, url: `${name}-${id}.vercel.app`, readyState: 'QUEUED' });
    }
    m = /^\/v13\/deployments\/([^/]+)$/.exec(ex.path);
    if (m && ex.method === 'GET') {
      const d = deployments.get(decodeURIComponent(m[1] ?? ''));
      if (!d) return err(ex, 404, 'not_found', 'Deployment not found');
      d.polls++;
      if (d.polls >= (options.readyAfterPolls ?? 1) && !d.ready) {
        d.ready = true;
        const p = projects.get(d.project);
        if (p) p.production = d.id;
      }
      return sendJson(ex.res, 200, { id: d.id, readyState: d.ready ? 'READY' : 'BUILDING' });
    }
    return err(ex, 404, 'not_found', 'Not found');
  };
  const server = await startFakeServer(handler);
  return {
    url: server.url,
    calls: server.calls,
    get uploadedFiles() {
      return uploadedFiles;
    },
    get deployments() {
      return deploymentCount;
    },
    siteUrl: (project) => `${server.url}/_site/${project}/`,
    resolveLive: (url) => {
      let u: URL;
      try {
        u = new URL(url);
      } catch {
        return null;
      }
      const suffix = '.vercel.app';
      if (u.protocol !== 'https:' || !u.hostname.endsWith(suffix)) return null;
      const project = u.hostname.slice(0, -suffix.length);
      if (!project || project.includes('.')) return null;
      return `${server.url}/_site/${project}${u.pathname}${u.search}`;
    },
    deployed: (project) => {
      const p = projects.get(project);
      const d = p?.production ? deployments.get(p.production) : undefined;
      return d ? Object.fromEntries(d.files.map((f) => [f.file, f.sha])) : null;
    },
    resetCounters() {
      uploadedFiles = 0;
    },
    close: () => server.close(),
  };
}
