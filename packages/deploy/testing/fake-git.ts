/**
 * Remoto git FALSO (F7_DESENHO §17) em `127.0.0.1`: `info/refs?service=git-receive-pack` + `git-receive-pack`, com o
 * token sintético em `Basic x-access-token:<token>` (outro = 401), com e sem fast-forward, branch protegida e queda de
 * conexão simulada. Dois motores:
 * - `git-http-backend`: o `git http-backend` do Git instalado (CGI) sobre um repositório NU temporário — a prova de
 *   que o pack e o protocolo do VNbobo são aceitos pelo git de verdade (`git fsck`, `git ls-tree -r`, `git log`);
 *   testes com ele usam `skipIf(!hasGit())`;
 * - `js`: um receptor mínimo em JS (desempacota, confere o SHA-1 do pack, a cabeça antiga e a conectividade) para
 *   quando não há Git.
 *
 * D1 (marco 1, 17/10/2026).
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FLUSH, parseReportStatus, pktLine, ZERO_ID, type GitObjectType } from '../src/git.ts';
import { CANARY_TOKEN } from './canary.ts';
import { parseCommit, parsePack, parseReceiveRequest, parseTree, type GitObject } from './git-objects.ts';
import { sendBytes, sendJson, startFakeServer, tokenOf, type Exchange, type FakeHost } from './http.ts';

export interface FakeGitRemoteOptions {
  /** `git-http-backend` (padrão quando há Git) ou o receptor mínimo em JS. */
  readonly backend?: 'git-http-backend' | 'js';
  /** Único token aceito (padrão: `CANARY_TOKEN`). */
  readonly token?: string;
  readonly owner?: string;
  readonly repo?: string;
  readonly branch?: string;
  /** Branch protegida contra substituição (`ng` no `report-status`). */
  readonly protectedBranch?: boolean;
  /** Derruba a conexão no N-ésimo envio (1 = o primeiro): queda de rede simulada. */
  readonly dropPush?: number;
  /** Desempacotar cada envio para contar os objetos (padrão: sim). */
  readonly inspectPushes?: boolean;
}

export interface PushRecord {
  readonly ok: boolean;
  /** Bytes do pack recebido. */
  readonly packBytes: number;
  readonly objects: number;
  readonly byType: Readonly<Record<GitObjectType, number>>;
  /** O que o servidor respondeu (texto do report-status). */
  readonly report: string;
}

export interface RemoteEntry {
  readonly path: string;
  readonly type: 'blob' | 'tree';
  readonly sha: string;
  readonly size: number;
}

/** `info/refs` + `git-receive-pack` (com e sem fast-forward). */
export interface FakeGitRemote extends FakeHost {
  readonly backend: 'git-http-backend' | 'js';
  /** Repositório nu (só no `git-http-backend`) — para `git fsck`, `git ls-tree -r`, `git log`. */
  readonly bareDir: string | null;
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  readonly pushes: readonly PushRecord[];
  refs(): Promise<Readonly<Record<string, string>>>;
  /** Cabeça da branch (`null` = repositório vazio). */
  head(): Promise<string | null>;
  /** Árvore recursiva de um commit (com as pastas). */
  listTree(commit: string): Promise<{ readonly root: string; readonly entries: readonly RemoteEntry[] }>;
  readObject(sha: string): Promise<{ readonly type: GitObjectType; readonly data: Buffer } | null>;
  /** Conteúdo DESCOMPRIMIDO de todos os objetos (o canário varre isto). */
  allObjectsContent(): Promise<Buffer>;
  /** Commits alcançáveis pela branch. */
  commitCount(): Promise<number>;
  /** `git fsck --full` (no JS: todos os objetos alcançáveis existem e conferem). */
  fsck(): Promise<{ readonly ok: boolean; readonly output: string }>;
}

/** Há um Git instalado com `http-backend`? */
export function hasGit(): boolean {
  try {
    const r = spawnSync('git', ['--exec-path'], { encoding: 'utf8', windowsHide: true });
    return r.status === 0 && Boolean(r.stdout.trim());
  } catch {
    return false;
  }
}

const CAPS = 'report-status side-band-64k delete-refs atomic quiet agent=novelo-fake/1';

function git(bare: string, args: readonly string[], input?: Buffer): Buffer {
  const r = spawnSync('git', ['-C', bare, ...args], {
    input,
    maxBuffer: 1 << 30,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${r.stderr?.toString('utf8').trim()}`);
  return r.stdout as Buffer;
}

/** Resposta CGI (`Status:`/`Content-Type:` + corpo). */
function parseCgi(out: Buffer): { status: number; headers: Record<string, string>; body: Buffer } {
  let sep = out.indexOf('\r\n\r\n');
  let skip = 4;
  if (sep < 0) {
    sep = out.indexOf('\n\n');
    skip = 2;
  }
  const head = out.subarray(0, Math.max(0, sep)).toString('latin1');
  const headers: Record<string, string> = {};
  let status = 200;
  for (const line of head.split(/\r?\n/)) {
    const c = line.indexOf(':');
    if (c < 0) continue;
    const k = line.slice(0, c).trim().toLowerCase();
    const v = line.slice(c + 1).trim();
    if (k === 'status') status = Number.parseInt(v, 10) || 200;
    else headers[k] = v;
  }
  return { status, headers, body: sep >= 0 ? out.subarray(sep + skip) : Buffer.alloc(0) };
}

function sideBand(data: Buffer): Buffer {
  const chunks: Buffer[] = [];
  for (let i = 0; i < data.length; i += 65515)
    chunks.push(pktLine(Buffer.concat([Buffer.from([1]), data.subarray(i, i + 65515)])));
  chunks.push(FLUSH);
  return Buffer.concat(chunks);
}

export async function fakeGitRemote(options: FakeGitRemoteOptions = {}): Promise<FakeGitRemote> {
  const backend = options.backend ?? (hasGit() ? 'git-http-backend' : 'js');
  const token = options.token ?? CANARY_TOKEN;
  const owner = options.owner ?? 'fulano-teste';
  const repo = options.repo ?? 'jogo-teste';
  const branch = options.branch ?? 'main';
  const branchRef = `refs/heads/${branch}`;
  const inspect = options.inspectPushes ?? true;
  const pushes: PushRecord[] = [];
  let pushCount = 0;

  // --- estado (um dos dois motores) ---
  let root: string | null = null;
  let bare: string | null = null;
  const objects = new Map<string, { type: GitObjectType; data: Buffer }>();
  const refMap = new Map<string, string>();
  if (backend === 'git-http-backend') {
    root = mkdtempSync(join(tmpdir(), 'vnbobo-fake-git-'));
    bare = join(root, owner, `${repo}.git`);
    mkdirSync(join(root, owner), { recursive: true });
    const init = spawnSync('git', ['init', '--bare', '-q', '-b', branch, bare], { windowsHide: true });
    if (init.status !== 0) throw new Error(`git init: ${init.stderr?.toString()}`);
    git(bare, ['config', 'http.receivepack', 'true']);
    git(bare, ['config', 'receive.denyNonFastForwards', options.protectedBranch ? 'true' : 'false']);
    git(bare, ['config', 'gc.auto', '0']);
  }

  const record = (body: Buffer, ok: boolean, report: string): void => {
    const byType = { commit: 0, tree: 0, blob: 0 };
    let objectsN = 0;
    const { pack } = parseReceiveRequest(body);
    if (inspect && pack.length) {
      try {
        for (const o of parsePack(pack)) {
          byType[o.type]++;
          objectsN++;
        }
      } catch {
        // pack quebrado: o servidor já recusou
      }
    } else if (pack.length >= 12) objectsN = pack.readUInt32BE(8);
    pushes.push({ ok, packBytes: pack.length, objects: objectsN, byType, report });
  };

  // --- receptor mínimo em JS ---
  const jsAdvertisement = (): Buffer => {
    const lines: Buffer[] = [pktLine('# service=git-receive-pack\n'), FLUSH];
    if (refMap.size === 0) lines.push(pktLine(`${ZERO_ID} capabilities^{}\0${CAPS}\n`));
    else
      [...refMap].forEach(([name, sha], i) =>
        lines.push(pktLine(i === 0 ? `${sha} ${name}\0${CAPS}\n` : `${sha} ${name}\n`)),
      );
    lines.push(FLUSH);
    return Buffer.concat(lines);
  };
  const reachable = (sha: string, seen = new Set<string>()): Set<string> => {
    const stack = [sha];
    while (stack.length) {
      const s = stack.pop() as string;
      if (seen.has(s)) continue;
      seen.add(s);
      const o = objects.get(s);
      if (!o) continue;
      if (o.type === 'commit') {
        const c = parseCommit(o.data);
        stack.push(c.tree, ...c.parents);
      } else if (o.type === 'tree') for (const e of parseTree(o.data)) stack.push(e.sha);
    }
    return seen;
  };
  const isAncestor = (anc: string, of: string): boolean => {
    const stack = [of];
    const seen = new Set<string>();
    while (stack.length) {
      const s = stack.pop() as string;
      if (s === anc) return true;
      if (seen.has(s)) continue;
      seen.add(s);
      const o = objects.get(s);
      if (o?.type === 'commit') stack.push(...parseCommit(o.data).parents);
    }
    return false;
  };
  const jsReceive = (body: Buffer): { response: Buffer; ok: boolean; report: string } => {
    const { commands, capabilities, pack } = parseReceiveRequest(body);
    const lines: string[] = [];
    let unpackOk = true;
    let incoming: GitObject[] = [];
    try {
      incoming = pack.length ? parsePack(pack) : [];
    } catch (e) {
      unpackOk = false;
      lines.push(`unpack ${(e as Error).message}`);
    }
    if (unpackOk) {
      for (const o of incoming) objects.set(o.sha, { type: o.type, data: o.data });
      lines.push('unpack ok');
    }
    let ok = unpackOk;
    for (const c of commands) {
      const current = refMap.get(c.ref) ?? ZERO_ID;
      let why: string | null = null;
      if (!unpackOk) why = 'unpacker error';
      else if (current !== c.old) why = 'failed to lock';
      else if (c.new !== ZERO_ID) {
        const all = reachable(c.new);
        if ([...all].some((s) => !objects.has(s))) why = 'missing necessary objects';
        else if (options.protectedBranch && current !== ZERO_ID && !isAncestor(current, c.new))
          why = 'protected branch hook declined';
      }
      if (why) {
        ok = false;
        lines.push(`ng ${c.ref} ${why}`);
      } else {
        if (c.new === ZERO_ID) refMap.delete(c.ref);
        else refMap.set(c.ref, c.new);
        lines.push(`ok ${c.ref}`);
      }
    }
    const report = Buffer.concat([...lines.map((l) => pktLine(`${l}\n`)), FLUSH]);
    return {
      response: capabilities.includes('side-band-64k') ? sideBand(report) : report,
      ok,
      report: lines.join('\n'),
    };
  };

  // --- servidor ---
  const prefix = `/${owner}/${repo}.git/`;
  const handler = async (ex: Exchange): Promise<void> => {
    if (!ex.path.startsWith(prefix)) return sendJson(ex.res, 404, { message: 'Not Found' });
    if (tokenOf(ex.req.headers.authorization) !== token) {
      ex.res.writeHead(401, { 'www-authenticate': 'Basic realm="falsa"', 'content-type': 'text/plain' });
      ex.res.end('Authentication failed');
      return;
    }
    ex.authorized = true;
    const sub = ex.path.slice(prefix.length);
    const service = ex.query.get('service');
    const isInfo = ex.method === 'GET' && sub === 'info/refs' && service === 'git-receive-pack';
    const isPush = ex.method === 'POST' && sub === 'git-receive-pack';
    if (!isInfo && !isPush) return sendJson(ex.res, 403, { message: 'só git-receive-pack nesta falsa' });
    if (isPush) {
      pushCount++;
      if (options.dropPush === pushCount) {
        ex.res.destroy();
        return;
      }
    }
    if (backend === 'js') {
      if (isInfo)
        return sendBytes(ex.res, 200, jsAdvertisement(), {
          'content-type': 'application/x-git-receive-pack-advertisement',
          'cache-control': 'no-cache',
        });
      const r = jsReceive(ex.body);
      record(ex.body, r.ok, r.report);
      return sendBytes(ex.res, 200, r.response, { 'content-type': 'application/x-git-receive-pack-result' });
    }
    const out = await new Promise<Buffer>((done, fail) => {
      const child = spawn('git', ['http-backend'], {
        windowsHide: true,
        env: {
          ...process.env,
          GIT_PROJECT_ROOT: root as string,
          GIT_HTTP_EXPORT_ALL: '1',
          GIT_HTTP_MAX_REQUEST_BUFFER: '2000M',
          REQUEST_METHOD: ex.method,
          PATH_INFO: ex.path,
          QUERY_STRING: ex.query.toString(),
          CONTENT_TYPE: ex.req.headers['content-type'] ?? '',
          CONTENT_LENGTH: String(ex.body.length),
          REMOTE_USER: 'falsa',
          REMOTE_ADDR: '127.0.0.1',
        },
      });
      const chunks: Buffer[] = [];
      child.stdout.on('data', (d: Buffer) => chunks.push(d));
      child.stderr.on('data', () => undefined);
      child.on('error', fail);
      child.on('close', () => done(Buffer.concat(chunks)));
      child.stdin.on('error', () => undefined);
      child.stdin.end(ex.body);
    });
    const cgi = parseCgi(out);
    if (isPush) {
      let report = '';
      try {
        const rs = parseReportStatus(cgi.body, true);
        report = [
          `unpack ${rs.unpack}`,
          ...[...rs.refs].map(([r, s]) => (s === 'ok' ? `ok ${r}` : `ng ${r} ${s}`)),
        ].join('\n');
        record(ex.body, rs.unpack === 'ok' && [...rs.refs.values()].every((s) => s === 'ok'), report);
      } catch {
        record(ex.body, false, report);
      }
    }
    return sendBytes(ex.res, cgi.status, cgi.body, cgi.headers);
  };
  const server = await startFakeServer(handler);

  const listTree = async (commit: string): Promise<{ root: string; entries: RemoteEntry[] }> => {
    if (backend === 'git-http-backend') {
      const b = bare as string;
      const rootSha = git(b, ['rev-parse', `${commit}^{tree}`])
        .toString('utf8')
        .trim();
      const out = git(b, ['ls-tree', '-r', '-t', '-l', '-z', commit]).toString('utf8');
      const entries: RemoteEntry[] = [];
      for (const rec of out.split('\0')) {
        if (!rec) continue;
        const tab = rec.indexOf('\t');
        const [, type, sha, size] = rec.slice(0, tab).split(/\s+/);
        if (type !== 'blob' && type !== 'tree') continue;
        entries.push({ path: rec.slice(tab + 1), type, sha: sha ?? '', size: type === 'blob' ? Number(size) : 0 });
      }
      return { root: rootSha, entries };
    }
    const c = objects.get(commit);
    if (!c || c.type !== 'commit') throw new Error('commit desconhecido');
    const rootSha = parseCommit(c.data).tree;
    const entries: RemoteEntry[] = [];
    const walk = (treeSha: string, prefixPath: string): void => {
      const t = objects.get(treeSha);
      if (!t) return;
      for (const e of parseTree(t.data)) {
        const p = prefixPath ? `${prefixPath}/${e.name}` : e.name;
        if (e.mode === '40000') {
          entries.push({ path: p, type: 'tree', sha: e.sha, size: 0 });
          walk(e.sha, p);
        } else entries.push({ path: p, type: 'blob', sha: e.sha, size: objects.get(e.sha)?.data.length ?? 0 });
      }
    };
    walk(rootSha, '');
    return { root: rootSha, entries };
  };

  const remote: FakeGitRemote = {
    url: server.url,
    calls: server.calls,
    backend,
    bareDir: bare,
    owner,
    repo,
    branch,
    pushes,
    async refs() {
      if (backend === 'js') return Object.fromEntries(refMap);
      const out = spawnSync('git', ['-C', bare as string, 'for-each-ref', '--format=%(objectname) %(refname)'], {
        encoding: 'utf8',
        windowsHide: true,
      }).stdout;
      const r: Record<string, string> = {};
      for (const line of out.split('\n')) {
        const [sha, name] = line.trim().split(' ');
        if (sha && name) r[name] = sha;
      }
      return r;
    },
    async head() {
      return (await remote.refs())[branchRef] ?? null;
    },
    listTree,
    async readObject(sha) {
      if (backend === 'js') return objects.get(sha) ?? null;
      const t = spawnSync('git', ['-C', bare as string, 'cat-file', '-t', sha], {
        encoding: 'utf8',
        windowsHide: true,
      });
      if (t.status !== 0) return null;
      const type = t.stdout.trim() as GitObjectType;
      return { type, data: git(bare as string, ['cat-file', type, sha]) };
    },
    async allObjectsContent() {
      if (backend === 'js') return Buffer.concat([...objects.values()].map((o) => o.data));
      return git(bare as string, ['cat-file', '--batch-all-objects', '--batch', '--unordered']);
    },
    async commitCount() {
      const h = await remote.head();
      if (!h) return 0;
      if (backend === 'js') return [...reachable(h)].filter((s) => objects.get(s)?.type === 'commit').length;
      return Number(
        git(bare as string, ['rev-list', '--count', branchRef])
          .toString('utf8')
          .trim(),
      );
    },
    async fsck() {
      if (backend === 'js') {
        const h = await remote.head();
        const missing = h ? [...reachable(h)].filter((s) => !objects.has(s)) : [];
        return { ok: missing.length === 0, output: missing.length ? `faltando: ${missing.join(' ')}` : '' };
      }
      const r = spawnSync('git', ['-C', bare as string, 'fsck', '--full', '--no-dangling'], {
        encoding: 'utf8',
        windowsHide: true,
      });
      const output = `${r.stdout}${r.stderr}`.trim();
      return { ok: r.status === 0 && !/error|missing|broken|corrupt/i.test(output), output };
    },
    async close() {
      await server.close();
      if (root) rmSync(root, { recursive: true, force: true });
    },
  };
  return remote;
}
