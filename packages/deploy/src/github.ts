/**
 * GitHub Pages (F7_DESENHO §4) — D1 marco 1 (17/10/2026).
 *
 * - **Conectar**: só token fine-grained (`github_pat_…`; o clássico `ghp_…` é recusado com explicação); `GET /user` e
 *   `GET /repos/{o}/{r}` (existe, `permissions.push`); validade do cabeçalho `github-authentication-token-expiration`.
 * - **Plano** (≤ 4 chamadas REST; +1 quando o `build.json` remoto não é a cópia publicada; +1 sem os metadados do
 *   cofre): `GET /repos/{o}/{r}`, `GET …/pages`, `GET …/git/ref/heads/<branch>` (409 = vazio),
 *   `GET …/git/trees/<cabeça>?recursive=1`; hash de cada arquivo = SHA-1 de blob do git; excluídos do modo do Pages;
 *   o `build.json` publicado = o blob de `game/build.json` da árvore remota (a cópia do cache quando é o mesmo SHA-1);
 *   `.github/**` remoto fica IGUAL (mexer em workflow exige outra permissão); repositório com arquivos que não são de
 *   um site VNbobo → `foreign` com o nome digitado.
 * - **Envio** por git HTTP inteligente: `info/refs?service=git-receive-pack` (a cabeça tem de ser a do plano),
 *   `git-receive-pack` com o pack em FLUXO só com os objetos novos (blobs que o remoto não tem, árvores do caminho,
 *   1 commit — SEM pai no padrão `current-only`); `<velho>` = a cabeça do plano (vale como force-with-lease);
 *   autenticação `Basic x-access-token:<token>` no cabeçalho (nunca na URL). 0 chamadas à API de blobs.
 * - **Pages**: `POST …/pages` (403 → "ligue o Pages uma vez" com o link; 422 em privado → "Pages grátis só em
 *   público"), `PUT …/pages` para o domínio próprio; espera `GET …/pages/builds/latest` (≤ 1 a cada 10 s, ≤ 60);
 *   conferência no ar SEM credencial.
 */
import { deflateSync } from 'node:zlib';
import {
  assertVnboboSite,
  assertPlanFor,
  assertWithinLimits,
  callJson,
  checkConnectToken,
  emitter,
  guardCommit,
  last4,
  liveCheck,
  localSite,
  nowOf,
  parseJson,
  responseError,
  secretFor,
  SITE_CHANGED,
  sleepOf,
  WARN,
  writePublishedCopy,
} from './common.ts';
import { DEPLOY_CONFIG } from './config.ts';
import type { DeployContext, DeployDriver, PlanInput } from './driver.ts';
import { deployError, externalText, HOST_MESSAGE_MAX, httpError, NETWORK_MESSAGE_MAX } from './errors.ts';
import { DOMAIN_RE } from './publish-file.ts';
import {
  buildTrees,
  commitBody,
  deflateBound,
  emptyPackStats,
  FLUSH,
  gitObjectSha,
  packObjectHeader,
  packStream,
  parseAdvertisement,
  parseReportStatus,
  pktLine,
  PackMismatchError,
  type PackObject,
  ZERO_ID,
} from './git.ts';
import { formatSize } from './limits.ts';
import { planDeploy } from './plan.ts';
import { citedByBuildJson, gitBlobSha, isCompressedPath, readSiteFile, readLocalBuildJson, sha256Hex } from './site.ts';
import type { Transport } from './transport.ts';
import type { CredentialMeta, DeployPlan, GitHubPagesTarget, HashedFile, PlanWarning } from './types.ts';

const API = 'https://api.github.com';
const GIT = 'https://github.com';
const AGENT = 'vnbobo/0.0.0';

/** Formatos de token do GitHub. */
const FINE_GRAINED_RE = /^github_pat_[A-Za-z0-9_]{20,}$/;
const CLASSIC_RE = /^ghp_[A-Za-z0-9]{20,}$/;
const OTHER_GH_RE = /^gh[ousr]_[A-Za-z0-9]{20,}$/;

interface GhRepo {
  readonly name?: string;
  readonly full_name?: string;
  readonly private?: boolean;
  readonly visibility?: string;
  readonly owner?: { readonly login?: string };
  readonly permissions?: { readonly push?: boolean; readonly admin?: boolean };
}
interface GhPages {
  readonly build_type?: 'legacy' | 'workflow';
  readonly cname?: string | null;
  readonly html_url?: string;
  readonly source?: { readonly branch?: string; readonly path?: string };
}
interface GhTree {
  readonly sha?: string;
  readonly truncated?: boolean;
  readonly tree?: readonly { path: string; mode: string; type: string; sha: string; size?: number }[];
}

/** Dados do plano para o `commit` (nunca segredo). */
interface GhPlanData {
  readonly author: { readonly login: string; readonly userId: number | null };
  readonly remoteTrees: readonly string[];
  readonly remoteRootTree: string | null;
  readonly mode: 'branch' | 'workflow';
  readonly pagesExists: boolean;
  readonly pagesCname: string | null;
  readonly repoPrivate: boolean;
  readonly siteUrl: string;
  readonly buildJsonSha256: string;
}

const repoPath = (t: GitHubPagesTarget): string => `${encodeURIComponent(t.owner)}/${encodeURIComponent(t.repo)}`;

const bearer = (token: string): string => `Bearer ${token}`;

/** `Basic base64("x-access-token:" + token)` — o valor montado entra no redator na hora. */
function basicAuth(ctx: DeployContext, token: string): string {
  const v = `Basic ${Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64')}`;
  ctx.redactor.add(v);
  ctx.redactor.add(v.slice(6));
  return v;
}

function classifyToken(ctx: DeployContext, token: string): void {
  if (CLASSIC_RE.test(token))
    throw deployError(
      ctx.redactor,
      'token.classic',
      'Este é um token clássico (ghp_…): ele alcança TODOS os seus repositórios.',
      'Crie um token fine-grained só para este repositório (Contas de publicação › GitHub › Criar o token).',
    );
  if (OTHER_GH_RE.test(token) || !FINE_GRAINED_RE.test(token))
    throw deployError(
      ctx.redactor,
      'token.kind',
      'Isto não parece um token fine-grained do GitHub (ele começa com github_pat_).',
      'Crie o token em Settings › Developer settings › Fine-grained tokens e cole de novo.',
    );
}

/** `2026-11-30 12:00:00 UTC` → ISO. */
function parseExpiration(v: string | undefined): string | null {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(UTC|[+-]\d{2}:?\d{2})?$/.exec(v.trim());
  if (!m) return null;
  const zone = !m[3] || m[3] === 'UTC' ? 'Z' : m[3];
  const d = new Date(`${m[1]}T${m[2]}${zone}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Endereço padrão do Pages (`<owner>.github.io/<repo>/`, ou o domínio próprio). */
export function defaultPagesUrl(owner: string, repo: string, cname?: string | null): string {
  if (cname) return `https://${cname}/`;
  const host = `${owner.toLowerCase()}.github.io`;
  return repo.toLowerCase() === host ? `https://${host}/` : `https://${host}/${repo}/`;
}

/** O arquivo do domínio próprio na raiz da branch (no modo "a partir de branch" é ele que vale no GitHub). */
const CNAME_FILE = 'CNAME';

/** Domínio normalizado (1ª linha, sem espaços nem ponto final, minúsculo); vazio = `null`. */
function normDomain(v: string | null | undefined): string | null {
  const d = (v ?? '').split(/\r?\n/, 1)[0]?.trim().toLowerCase().replace(/\.$/, '') ?? '';
  return d || null;
}

/** O domínio próprio antes e depois de uma publicação no GitHub Pages (W17, codigo-04). */
export interface DomainPlan {
  /** O que o GitHub tem agora (`pages.cname`); `null` = o endereço do GitHub. */
  readonly before: string | null;
  /** O que fica depois desta publicação. */
  readonly after: string | null;
  /** O `CNAME` do repositório FICA (o site local não tem o arquivo e o alvo não desliga nem troca o domínio). */
  readonly keepRemoteFile: boolean;
}

/**
 * W17 (codigo-04): o domínio próprio numa publicação. O VNbobo LIGA ou TROCA o domínio (`target.cname` = texto: esse
 * domínio; o `CNAME` remoto só fica se já for ele) e NUNCA o desliga sozinho: `target.cname` AUSENTE (CLI,
 * `publish.json` de antes) ou `null` (o "Domínio próprio" vazio do editor — o campo nasce vazio, então `null` quase
 * sempre é "não preenchi", não "desligue") = o VNbobo não mexe no domínio: o `CNAME` do repositório (gravado pelo GitHub
 * ao ligar o domínio em Settings › Pages, ou à mão) FICA quando o site local não tem o arquivo — no modo "a partir de
 * branch" tirá-lo desliga o domínio —, nenhum `PUT …/pages` e o plano INFORMA (`domainKept`) como desligar no GitHub;
 * o `CNAME` do site local manda (só no modo branch: no `workflow` o GitHub ignora o arquivo). Correção final da W17:
 * antes, `null` desligava (com o aviso `domainChange`), e o editor não tem como escrever o domínio num destino já
 * configurado — o aviso mandava fazer o impossível.
 */
export function planDomain(
  target: GitHubPagesTarget,
  mode: 'branch' | 'workflow',
  pagesCname: string | null,
  localCname: Uint8Array | null,
  remoteFiles: readonly HashedFile[],
): DomainPlan {
  const before = normDomain(pagesCname);
  const remote = remoteFiles.find((f) => f.path === CNAME_FILE);
  const want = normDomain(target.cname);
  if (!want) {
    const after = localCname && mode === 'branch' ? normDomain(new TextDecoder().decode(localCname)) : before;
    return { before, after, keepRemoteFile: !localCname && remote !== undefined };
  }
  const enc = new TextEncoder();
  const same =
    remote !== undefined && [want, `${want}\n`, `${want}\r\n`].some((v) => gitBlobSha(enc.encode(v)) === remote.hash);
  return { before, after: want, keepRemoteFile: !localCname && same };
}

/**
 * O aviso `domainChange` do plano: o domínio desliga (só com o arquivo `CNAME` do site VAZIO — o VNbobo não desliga
 * sozinho), troca, ou liga com um site do VNbobo já no ar — o endereço muda, e o progresso salvo no navegador dos
 * jogadores fica no endereço antigo (outra origem). Cada aviso diz um caminho que existe para manter o que está no ar.
 * `null` = nada muda.
 */
export function domainChangeWarning(
  redactor: DeployContext['redactor'] | null,
  target: GitHubPagesTarget,
  d: DomainPlan,
  published: boolean,
): PlanWarning | null {
  if (d.before === d.after) return null;
  const show = (v: string): string => (DOMAIN_RE.test(v) ? v : externalText(redactor, v, 80));
  const ghUrl = defaultPagesUrl(target.owner, target.repo, null);
  const saves = 'o progresso salvo no navegador fica no endereço antigo';
  if (d.before && !d.after)
    return {
      code: 'domainChange',
      message: `O GitHub está com o domínio próprio ${show(d.before)} ligado e esta publicação o DESLIGA (o arquivo CNAME da pasta do site está vazio): o site passa para ${ghUrl} e quem jogava em ${show(d.before)} perde o progresso (${saves}). Para manter o domínio, cancele e escreva ${show(d.before)} nesse arquivo CNAME (ou apague o arquivo).`,
    };
  if (d.before && d.after)
    return {
      code: 'domainChange',
      message: `O domínio próprio muda de ${show(d.before)} para ${show(d.after)}: quem jogava em ${show(d.before)} perde o progresso (${saves}).`,
    };
  if (!published || !d.after) return null;
  return {
    code: 'domainChange',
    message: `O endereço do site muda para https://${show(d.after)}/: quem já jogava em ${ghUrl} perde o progresso (${saves}).`,
  };
}

/**
 * A informação `domainKept` do plano (correção final da W17, codigo-04): o GitHub tem um domínio próprio que o destino
 * não diz (`cname` ausente ou `null` — ligado em Settings › Pages) e ele CONTINUA: onde o site fica e como desligar
 * (no GitHub — o VNbobo não desliga sozinho). `null` = o destino diz o domínio, ou não há domínio, ou ele muda.
 */
export function domainKeptNotice(
  redactor: DeployContext['redactor'] | null,
  target: GitHubPagesTarget,
  d: DomainPlan,
): PlanWarning | null {
  if (!d.before || d.after !== d.before || normDomain(target.cname) !== null) return null;
  const domain = DOMAIN_RE.test(d.before) ? d.before : externalText(redactor, d.before, 80);
  const ghUrl = defaultPagesUrl(target.owner, target.repo, null);
  return {
    code: 'domainKept',
    message: `O domínio próprio ${domain}, ligado no GitHub, continua: o site fica em https://${domain}/ (o endereço ${ghUrl} leva a ele). Para desligar o domínio, remova-o no GitHub: Settings › Pages › Custom domain › Remove (https://github.com/${target.owner}/${target.repo}/settings/pages).`,
  };
}

/** Bytes de um blob no pack (cabeçalho + zlib): exato no texto, limite superior na mídia já comprimida. */
function packedSize(path: string, bytes: Uint8Array): number {
  const header = packObjectHeader('blob', bytes.length).length;
  if (isCompressedPath(path)) return header + deflateBound(bytes.length);
  return header + deflateSync(bytes, { level: DEPLOY_CONFIG.packZlibLevelText }).length;
}

async function readRepo(t: Transport, ctx: DeployContext, target: GitHubPagesTarget, auth: string): Promise<GhRepo> {
  const r = await callJson<GhRepo>(t, ctx, 'GET', `${API}/repos/${repoPath(target)}`, auth, {
    resource: `${target.owner}/${target.repo}`,
  });
  return r.json ?? {};
}

export const githubPagesDriver: DeployDriver<GitHubPagesTarget> = {
  kind: 'github-pages',

  async connect(input, ctx) {
    const token = checkConnectToken(ctx, input);
    classifyToken(ctx, token);
    if (!input.owner || !input.repo)
      throw deployError(
        ctx.redactor,
        'connect.invalid',
        'Falta o repositório.',
        'Escreva o dono e o nome do repositório.',
      );
    const t = ctx.transport('github');
    const auth = bearer(token);
    const user = await callJson<{ login?: string; id?: number }>(t, ctx, 'GET', `${API}/user`, auth);
    const login = user.json?.login;
    if (!login) throw httpError(ctx.redactor, 'github', 401);
    const target = { owner: input.owner, repo: input.repo } as GitHubPagesTarget;
    const repo = await readRepo(t, ctx, target, auth);
    const owner = repo.owner?.login ?? input.owner;
    const name = repo.name ?? input.repo;
    const problems: string[] = [];
    if (!repo.permissions?.push)
      problems.push('O token não pode gravar neste repositório: dê "Contents: Read and write" a ele.');
    const meta: CredentialMeta = {
      account: `github:${owner}/${name}`,
      host: 'github',
      login,
      ...(typeof user.json?.id === 'number' ? { userId: user.json.id } : {}),
      repo: `${owner}/${name}`,
      last4: last4(token),
      expiresAt: parseExpiration(user.headers['github-authentication-token-expiration']),
      scopesOk: problems.length === 0,
      problems,
      savedAt: nowOf(ctx).toISOString(),
    };
    await ctx.credentials.save(meta.account, token, meta);
    return meta;
  },

  async plan(input: PlanInput<GitHubPagesTarget>, ctx) {
    const { target } = input;
    const token = await secretFor(ctx, target.account);
    classifyToken(ctx, token);
    const auth = bearer(token);
    const t = ctx.transport('github');
    const now = nowOf(ctx);
    const res = `${target.owner}/${target.repo}`;

    // 1. Repositório e Pages.
    const repo = await readRepo(t, ctx, target, auth);
    if (repo.permissions && !repo.permissions.push)
      throw deployError(
        ctx.redactor,
        'permission.denied',
        `O token não pode gravar no repositório ${res}.`,
        'No GitHub, edite o token: Permissions › Contents: "Read and write".',
      );
    const pagesRes = await callJson<GhPages>(t, ctx, 'GET', `${API}/repos/${repoPath(target)}/pages`, auth, {
      ok: [200, 404],
      resource: res,
    });
    const pages = pagesRes.status === 200 ? (pagesRes.json ?? {}) : null;
    const mode: 'branch' | 'workflow' = pages?.build_type === 'workflow' ? 'workflow' : 'branch';

    // 2. Cabeça e árvore remotas.
    const refRes = await callJson<{ object?: { sha?: string } }>(
      t,
      ctx,
      'GET',
      `${API}/repos/${repoPath(target)}/git/ref/heads/${target.branch.split('/').map(encodeURIComponent).join('/')}`,
      auth,
      { ok: [200, 404, 409], resource: res },
    );
    const head = refRes.status === 200 ? (refRes.json?.object?.sha ?? null) : null;
    let remoteFiles: HashedFile[] = [];
    let remoteTrees: string[] = [];
    let remoteRootTree: string | null = null;
    if (head) {
      const tree = await callJson<GhTree>(
        t,
        ctx,
        'GET',
        `${API}/repos/${repoPath(target)}/git/trees/${head}?recursive=1`,
        auth,
        { resource: res },
      );
      if (tree.json?.truncated)
        throw deployError(
          ctx.redactor,
          'remote.tooBig',
          'O repositório tem arquivos demais para o GitHub listar de uma vez.',
          'Publique num repositório novo e vazio.',
        );
      remoteRootTree = tree.json?.sha ?? null;
      for (const e of tree.json?.tree ?? []) {
        if (e.type === 'blob') remoteFiles.push({ path: e.path, size: e.size ?? 0, hash: e.sha });
        else if (e.type === 'tree') remoteTrees.push(e.sha);
      }
      if (remoteRootTree) remoteTrees.push(remoteRootTree);
    }

    // 3. Site local (hash de blob; tamanho no pack medido na mesma passada).
    const wireBytesByHash: Record<string, number> = {};
    let localCname: Uint8Array | null = null;
    const local = await localSite(input.siteDir, 'github-pages', { mode }, (f, bytes) => {
      if (wireBytesByHash[f.hash] === undefined) wireBytesByHash[f.hash] = packedSize(f.path, bytes);
      if (f.path === CNAME_FILE) localCname = bytes;
    });
    assertVnboboSite(ctx, local);

    // 4. `build.json` publicado (o do remoto; a cópia do cache quando é o mesmo blob).
    const remoteBj = remoteFiles.find((f) => f.path === 'game/build.json');
    const copySha = input.publishedBuildJson ? gitBlobSha(input.publishedBuildJson) : null;
    let publishedBytes: Uint8Array | null = null;
    if (remoteBj) {
      if (copySha === remoteBj.hash && input.publishedBuildJson) publishedBytes = input.publishedBuildJson;
      else {
        const blob = await callJson<{ content?: string; encoding?: string }>(
          t,
          ctx,
          'GET',
          `${API}/repos/${repoPath(target)}/git/blobs/${remoteBj.hash}`,
          auth,
          { resource: res },
        );
        if (blob.json?.encoding === 'base64' && typeof blob.json.content === 'string')
          publishedBytes = Buffer.from(blob.json.content.replace(/\s+/g, ''), 'base64');
      }
    }
    const cited = citedByBuildJson(publishedBytes);
    const userFiles = remoteFiles.filter((f) => !f.path.startsWith('.github/'));
    // vazio, ou com o build.json do VNbobo na raiz de game/ (só `.github/` sem site = NÃO é do VNbobo)
    const isVnbobo = remoteFiles.length === 0 || cited !== null;

    // 5. Avisos.
    const isPrivate = repo.private === true || repo.visibility === 'private';
    const meta = (await ctx.credentials.list()).find((m) => m.account === target.account);
    let author: { login: string; userId: number | null };
    if (meta) author = { login: meta.login, userId: meta.userId ?? null };
    else {
      const u = await callJson<{ login?: string; id?: number }>(t, ctx, 'GET', `${API}/user`, auth);
      author = { login: u.json?.login ?? target.owner, userId: typeof u.json?.id === 'number' ? u.json.id : null };
    }
    // Domínio próprio (W17, codigo-04): o de agora (o que o GitHub diz) e o de depois desta publicação.
    const domain = planDomain(target, mode, pages?.cname ?? null, localCname, remoteFiles);
    const siteUrl = target.siteUrl ?? defaultPagesUrl(target.owner, target.repo, domain.after);
    const warnings: PlanWarning[] = [];
    const domainWarning =
      domainChangeWarning(ctx.redactor, target, domain, head !== null && cited !== null) ??
      domainKeptNotice(ctx.redactor, target, domain);
    if (domainWarning) warnings.push(domainWarning);
    if (isPrivate)
      warnings.push({
        code: 'publicSiteFromPrivateRepo',
        message:
          'O repositório é privado, mas o SITE continua público para quem tiver o link (e o Pages em privado exige plano pago).',
      });
    else
      warnings.push({
        code: 'public',
        message: 'Repositório PÚBLICO: qualquer pessoa pode ver e baixar as músicas e imagens do jogo.',
      });
    warnings.push({
      code: 'history',
      message:
        target.history === 'keep'
          ? 'O que já foi publicado continua no histórico do repositório; para apagar de vez, apague o repositório.'
          : 'O repositório guarda só esta versão (a anterior sai do histórico visível; para apagar de vez, apague o repositório).',
    });
    warnings.push(WARN.rights());
    if (mode === 'workflow')
      warnings.push({
        code: 'workflowMode',
        message: 'Este repositório publica pelo GitHub Actions: o arquivo de automação dele fica igual.',
      });
    if (target.mode !== mode)
      warnings.push({
        code: 'targetMismatch',
        message: `O publish.json diz modo "${target.mode}", mas o GitHub está em "${mode}" — vale o do GitHub.`,
      });
    if (copySha && remoteBj && copySha !== remoteBj.hash)
      warnings.push(WARN.changedOutside('o build.json no GitHub não é o da última publicação deste computador'));
    else if (target.last?.commit && head && head !== target.last.commit)
      warnings.push(WARN.changedOutside('o repositório recebeu outro envio depois da última publicação'));
    const exp = WARN.tokenExpiring(meta?.expiresAt, now);
    if (exp) warnings.push(exp);

    const base = {
      target,
      local: { files: local.files, excluded: local.excluded, digest: local.digest },
      remote: {
        head,
        files: remoteFiles,
        preserve: (p: string) => p.startsWith('.github/') || (p === CNAME_FILE && domain.keepRemoteFile),
      },
      published: cited ? { cited } : null,
      destination: {
        kind: 'github-pages' as const,
        host: 'github' as const,
        account: target.account,
        login: author.login,
        owner: repo.owner?.login ?? target.owner,
        repo: repo.name ?? target.repo,
        branch: target.branch,
      },
      siteUrl,
      hideFromSearch: input.hideFromSearch,
      visibility: isPrivate ? ('private' as const) : ('public' as const),
      history: target.history,
      foreign: isVnbobo
        ? { files: 0, needsTypedConfirm: false }
        : { files: Math.max(userFiles.length, 1), needsTypedConfirm: true, confirmName: repo.name ?? target.repo },
      warnings,
      wireBytes: (f: HashedFile) => wireBytesByHash[f.hash] ?? deflateBound(f.size) + 8,
    };
    // Árvores novas + commit + cabeçalho/fim do pack + o comando: medidos sobre a lista final.
    const first = planDeploy(base);
    const remoteTreeSet = new Set(remoteTrees);
    const built = buildTrees(first.finalFiles.map((f) => ({ path: f.path, sha: f.hash })));
    let overhead = 12 + 20 + 200 + 400; // pack + commit + comando (estimativa folgada)
    for (const tr of built.trees.values())
      if (!remoteTreeSet.has(tr.sha))
        overhead += packObjectHeader('tree', tr.body.length).length + deflateBound(tr.body.length);
    const data: GhPlanData = {
      author,
      remoteTrees,
      remoteRootTree,
      mode,
      pagesExists: pages !== null,
      pagesCname: pages?.cname ?? null,
      repoPrivate: isPrivate,
      siteUrl,
      buildJsonSha256: local.buildJsonSha256 ?? '',
    };
    const plan = planDeploy({
      ...base,
      wireOverhead: overhead,
      driverData: data as unknown as Record<string, unknown>,
    });
    assertWithinLimits(ctx, plan, 'Diminua o site (músicas e imagens menores) ou publique no Cloudflare.');
    return plan;
  },

  async commit(plan: DeployPlan, input: PlanInput<GitHubPagesTarget>, ctx, onEvent) {
    const emit = emitter(ctx, onEvent);
    return guardCommit(ctx, emit, async () => {
      const { target } = input;
      assertPlanFor(ctx, plan, 'github-pages', target.id);
      assertWithinLimits(ctx, plan, 'Diminua o site ou publique no Cloudflare.');
      const data = plan.driverData as unknown as GhPlanData;
      const token = await secretFor(ctx, target.account);
      classifyToken(ctx, token);
      const auth = bearer(token);
      const git = basicAuth(ctx, token);
      const api = ctx.transport('github');
      const res = `${target.owner}/${target.repo}`;
      const now = nowOf(ctx);
      const sleep = sleepOf(ctx);

      // 1. Objetos: árvores do caminho que o remoto não tem + commit (+ os blobs de `transfer`).
      emit.step('check', 'Montando a versão nova…');
      const built = buildTrees(plan.finalFiles.map((f) => ({ path: f.path, sha: f.hash })));

      // 2. Anúncio: a cabeça remota tem de ser a do plano (também quando nada mudou).
      const infoUrl = `${GIT}/${repoPath(target)}.git/info/refs?service=git-receive-pack`;
      const info = await api.request({
        method: 'GET',
        url: infoUrl,
        headers: { authorization: git, accept: 'application/x-git-receive-pack-advertisement' },
        ...(ctx.signal ? { signal: ctx.signal } : {}),
      });
      if (info.status !== 200) throw responseError(ctx, 'github', info, parseJson(info.body), res);
      const adv = parseAdvertisement(info.body);
      const current = adv.refs.get(`refs/heads/${target.branch}`) ?? null;
      if (current !== plan.remoteHead)
        throw deployError(
          ctx.redactor,
          'remote.changed',
          'O site foi alterado no GitHub depois do resumo (outro computador ou envio à mão).',
          'Peça o resumo de novo: ele mostra o que será substituído.',
        );
      const unchanged =
        plan.upload.length === 0 &&
        plan.remove.length === 0 &&
        plan.remoteHead !== null &&
        built.root === data.remoteRootTree;
      let newHead = plan.remoteHead;
      if (!unchanged) {
        const remoteTrees = new Set(data.remoteTrees);
        const email =
          data.author.userId !== null
            ? `${data.author.userId}+${data.author.login}@users.noreply.github.com`
            : `${data.author.login}@users.noreply.github.com`;
        const commit = commitBody({
          tree: built.root,
          parent: target.history === 'keep' ? plan.remoteHead : null,
          author: { name: data.author.login, email },
          when: now,
          message: `VNbobo: ${input.projectId} (${now.toISOString().slice(0, 10)})`,
        });
        const commitSha = gitObjectSha('commit', commit);
        const objects: PackObject[] = [];
        for (const f of plan.transfer)
          objects.push({
            type: 'blob',
            sha: f.hash,
            level: isCompressedPath(f.path) ? DEPLOY_CONFIG.packZlibLevelBinary : DEPLOY_CONFIG.packZlibLevelText,
            read: () => readSiteFile(input.siteDir, f.path),
          });
        for (const tr of built.trees.values())
          if (!remoteTrees.has(tr.sha))
            objects.push({ type: 'tree', sha: tr.sha, level: DEPLOY_CONFIG.packZlibLevelText, read: () => tr.body });
        objects.push({ type: 'commit', sha: commitSha, level: DEPLOY_CONFIG.packZlibLevelText, read: () => commit });

        if (!adv.capabilities.has('report-status'))
          throw deployError(ctx.redactor, 'push.unsupported', 'O servidor git não confirma o envio.', 'Tente de novo.');
        const sideBand = adv.capabilities.has('side-band-64k');
        const caps = ['report-status', ...(sideBand ? ['side-band-64k'] : []), `agent=${AGENT}`].join(' ');
        const command = pktLine(`${plan.remoteHead ?? ZERO_ID} ${commitSha} refs/heads/${target.branch}\0${caps}\n`);

        // 3. Envio do pack em fluxo.
        emit.step('upload', 'Enviando para o GitHub…');
        const stats = emptyPackStats();
        const total = plan.summary.bytesOnWire;
        let lastReport = 0;
        let mismatch = false;
        async function* body(): AsyncGenerator<Uint8Array> {
          yield Buffer.concat([command, FLUSH]);
          try {
            yield* packStream(objects, stats);
          } catch (e) {
            if (e instanceof PackMismatchError) mismatch = true;
            throw e;
          }
        }
        let push;
        try {
          push = await api.request({
            method: 'POST',
            url: `${GIT}/${repoPath(target)}.git/git-receive-pack`,
            headers: {
              authorization: git,
              'content-type': 'application/x-git-receive-pack-request',
              accept: 'application/x-git-receive-pack-result',
            },
            body: body(),
            onSent: (n) => {
              if (n - lastReport >= 1 << 20) {
                lastReport = n;
                emit.progress(n, Math.max(total, n));
              }
            },
            ...(ctx.signal ? { signal: ctx.signal } : {}),
          });
        } catch (e) {
          if (mismatch) throw SITE_CHANGED(ctx);
          throw e;
        }
        if (push.status !== 200) throw responseError(ctx, 'github', push, parseJson(push.body), res);
        emit.progress(stats.bytes, Math.max(total, stats.bytes));
        const report = parseReportStatus(push.body, sideBand);
        const refStatus = report.refs.get(`refs/heads/${target.branch}`);
        if (report.unpack !== 'ok' || refStatus !== 'ok') {
          const why = `${report.fatal ?? ''} ${refStatus ?? ''} ${report.unpack}`.trim();
          if (/protected|non-fast-forward|hook declined/i.test(why))
            throw deployError(
              ctx.redactor,
              'branch.protected',
              `A branch ${target.branch} está protegida contra substituição (detalhe técnico: "${externalText(ctx.redactor, why, NETWORK_MESSAGE_MAX)}").`,
              'Desligue a proteção da branch (Settings › Branches) ou publique com o histórico completo (history: keep).',
            );
          if (/stale|fetch first|lock|expected|cannot lock/i.test(why))
            throw deployError(
              ctx.redactor,
              'remote.changed',
              'O site foi alterado no GitHub durante o envio.',
              'Peça o resumo de novo e publique.',
            );
          throw deployError(
            ctx.redactor,
            'push.rejected',
            `O GitHub recusou o envio (detalhe técnico: "${externalText(ctx.redactor, why, HOST_MESSAGE_MAX)}").`,
            'Publique de novo; se continuar, avise quem cuida do VNbobo.',
          );
        }
        emit.log(
          `Enviado: ${stats.objects} objetos (${stats.byType.blob} arquivos, ${stats.byType.tree} pastas, ${stats.byType.commit} commit), ${formatSize(stats.bytes)} (${stats.bytes} bytes).`,
        );
        newHead = commitSha;
      }

      // 4. Pages: ligar (1ª vez) e o domínio próprio.
      emit.step('activate', 'Ligando o GitHub Pages…');
      if (!data.pagesExists) {
        const r = await api.request({
          method: 'POST',
          url: `${API}/repos/${repoPath(target)}/pages`,
          headers: { authorization: auth, accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ build_type: 'legacy', source: { branch: target.branch, path: '/' } }),
        });
        if (r.status === 403 && !/rate limit/i.test(Buffer.from(r.body).toString('utf8')))
          throw deployError(
            ctx.redactor,
            'pages.notEnabled',
            'O site foi enviado, mas o token não conseguiu ligar o GitHub Pages.',
            `Ligue o Pages uma vez: Settings › Pages › Branch "${target.branch}" / (root) — https://github.com/${target.owner}/${target.repo}/settings/pages — e publique de novo.`,
            { httpStatus: 403 },
          );
        if (r.status === 422 && data.repoPrivate)
          throw deployError(
            ctx.redactor,
            'pages.privatePlan',
            'O GitHub Pages grátis só publica repositório público.',
            'Torne o repositório público (Settings › General › Change visibility) ou publique no Cloudflare.',
            { httpStatus: 422 },
          );
        if (r.status !== 201 && r.status !== 409) throw responseError(ctx, 'github', r, parseJson(r.body), res);
      }
      // o VNbobo só LIGA ou TROCA o domínio (`cname` ausente/`null` não mexe — W17, codigo-04; `planDomain`)
      const wantDomain = normDomain(target.cname);
      if (wantDomain !== null && wantDomain !== normDomain(data.pagesCname)) {
        await callJson(api, ctx, 'PUT', `${API}/repos/${repoPath(target)}/pages`, auth, {
          body: { cname: target.cname, https_enforced: true },
          ok: [200, 204],
          resource: res,
        });
      }

      // 5. Espera do Pages (contada à parte) e conferência no ar.
      emit.step('wait', 'O GitHub está montando o site…');
      let pagesBuilt = data.mode === 'workflow';
      if (!pagesBuilt) {
        for (let i = 0; i < DEPLOY_CONFIG.pagesPollMax; i++) {
          if (i > 0) await sleep(DEPLOY_CONFIG.pagesPollIntervalMs);
          const b = await api.request({
            method: 'GET',
            url: `${API}/repos/${repoPath(target)}/pages/builds/latest`,
            headers: { authorization: auth, accept: 'application/json' },
          });
          if (b.status === 404) continue;
          if (b.status !== 200) throw responseError(ctx, 'github', b, parseJson(b.body), res);
          const j = (parseJson(b.body) ?? {}) as { status?: string; commit?: string; error?: { message?: string } };
          if (j.status === 'errored')
            throw deployError(
              ctx.redactor,
              'pages.buildFailed',
              `O GitHub não conseguiu montar o site${typeof j.error?.message === 'string' && j.error.message ? ` (${externalText(ctx.redactor, j.error.message, HOST_MESSAGE_MAX)})` : ''}.`,
              'Publique de novo; se continuar, veja Settings › Pages no GitHub.',
            );
          if (j.status === 'built' && (!j.commit || j.commit === newHead)) {
            pagesBuilt = true;
            break;
          }
        }
      }
      emit.step('verify', 'Conferindo o site no ar…');
      const live =
        pagesBuilt &&
        (await liveCheck(
          ctx,
          data.siteUrl,
          data.buildJsonSha256,
          data.mode === 'workflow' ? DEPLOY_CONFIG.pagesPollMax : 3,
          DEPLOY_CONFIG.pagesPollIntervalMs,
        ));
      if (live) {
        const bj = readLocalBuildJson(input.siteDir);
        if (bj && sha256Hex(bj) === data.buildJsonSha256) writePublishedCopy(ctx, input, bj);
      }
      if (!live) emit.log('O GitHub ainda está montando: o link já vale e atualiza sozinho em alguns minutos.');
      const result = {
        siteUrl: data.siteUrl,
        live,
        last: {
          at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          ...(newHead ? { commit: newHead } : {}),
          files: plan.finalFiles.length,
          bytes: plan.summary.bytesTotal,
          buildJson: data.buildJsonSha256,
        },
      };
      emit.done(result.siteUrl, live);
      return result;
    });
  },
};
