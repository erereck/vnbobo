/**
 * Vercel (F7_DESENHO §7) — D1 marco 2 (17/10/2026).
 *
 * - **Conectar**: `GET /v2/user` (o token vale para a CONTA inteira — aviso no plano).
 * - **Plano**: o site precisa caber no plano grátis (≤ 100 MB por implantação: recusa ANTES de enviar, com a frase
 *   do limite — o SUB de 134 MiB não cabe); o projeto (`GET /v9/projects/{nome}`: com framework ou ligado a um
 *   repositório = não é do VNbobo → `foreign`, nome digitado); a última implantação de produção
 *   (`GET /v6/deployments?projectId=…&target=production&limit=1&state=READY` + `GET /v6/deployments/{id}/files`)
 *   dá o que já está lá (hash SHA-1 por arquivo); o `build.json` publicado vem do site no ar, sem credencial — SÓ de
 *   um domínio de produção que a API informou (`targets.production.alias`/`alias`; `vercelCopiesOrigin`), nunca do
 *   `siteUrl` do `publish.json` (dado não confiável); as cópias que entram na implantação geram o aviso
 *   `publishedCopies` (quantas e de onde).
 * - **Envio**: `POST /v13/deployments` (sem framework, produção) com a lista inteira; a resposta `missing_files` diz
 *   o que a Vercel ainda NÃO tem (ela guarda por SHA-1 na conta inteira) e só isso vai por `POST /v2/files`
 *   (`x-vercel-digest: <sha1>`); depois pede de novo (até 3 rodadas). Uma queda no meio deixa o que já foi lá: a
 *   próxima publicação manda só o que faltou. Espera `READY` (`GET /v13/deployments/{id}`) e confere no ar sem
 *   credencial. O `bytesOnWire` do plano é o que não estava na última implantação (limite superior).
 *
 * Os caminhos e campos da API seguem a documentação de 17/10/2026 (`vercel.com/docs/rest-api`); a conferência contra
 * a Vercel de verdade é MANUAL (AC1 d).
 */
import {
  assertVnboboSite,
  assertPlanFor,
  assertWithinLimits,
  callJson,
  checkConnectToken,
  emitter,
  fetchLiveBuildJson,
  fetchPublishedCopies,
  guardCommit,
  last4,
  liveCheck,
  localSite,
  nowOf,
  parseJson,
  responseError,
  secretFor,
  sleepOf,
  WARN,
  writePublishedCopy,
} from './common.ts';
import { DEPLOY_CONFIG } from './config.ts';
import type { DeployContext, DeployDriver, PlanInput } from './driver.ts';
import { deployError } from './errors.ts';
import { planDeploy } from './plan.ts';
import { DOMAIN_RE } from './publish-file.ts';
import { citedByBuildJson, readSiteFile, sha1Hex, sha256Hex, readLocalBuildJson } from './site.ts';
import { createLiveClient, type Transport } from './transport.ts';
import type { CredentialMeta, DeployPlan, HashedFile, PlanWarning, VercelTarget } from './types.ts';

const API = 'https://api.vercel.com';

interface VcProject {
  readonly id?: string;
  readonly name?: string;
  readonly framework?: string | null;
  readonly link?: unknown;
  /** Domínios da produção atual (`targets.production.alias`) — de onde o plano baixa a versão no ar. */
  readonly targets?: { readonly production?: { readonly alias?: unknown } | null } | null;
  /** Domínios do projeto (lido com tolerância: lista de textos ou de `{ domain }`). */
  readonly alias?: unknown;
}
interface VcFileNode {
  readonly name: string;
  readonly type: string;
  readonly uid?: string;
  readonly children?: readonly VcFileNode[];
}
interface VcPlanData {
  readonly siteUrl: string;
  /** De onde vêm a versão publicada e as cópias: um domínio de produção que a API informou (`null` = nenhum). */
  readonly copiesFrom: string | null;
  readonly buildJsonSha256: string;
}

const bearer = (token: string): string => `Bearer ${token}`;

/** Domínios de produção que a API da Vercel informou para o projeto (minúsculos, conferidos, em ordem). */
export function vercelProductionDomains(project: VcProject | null | undefined): string[] {
  const out = new Set<string>();
  const add = (d: unknown): void => {
    if (typeof d !== 'string') return;
    const v = d.toLowerCase();
    if (DOMAIN_RE.test(v)) out.add(v);
  };
  const prod = project?.targets?.production;
  if (prod && Array.isArray(prod.alias)) prod.alias.forEach(add);
  if (Array.isArray(project?.alias))
    for (const a of project.alias as unknown[])
      add(typeof a === 'string' ? a : a && typeof a === 'object' ? (a as { domain?: unknown }).domain : undefined);
  return [...out].sort();
}

/**
 * De onde o plano baixa a versão no ar (SEM credencial): SÓ um domínio que a API informou — o do `siteUrl` se for um
 * deles, senão `<projeto>.vercel.app` se for um deles, senão o primeiro `*.vercel.app`, senão o primeiro. `null` =
 * a API não informou nenhum (não baixa nada: o `siteUrl` do `publish.json` é dado não confiável e
 * `<projeto>.vercel.app` pode ser de OUTRA conta quando o nome já estava tomado).
 */
export function vercelCopiesOrigin(project: string, domains: readonly string[], siteUrl?: string): string | null {
  if (!domains.length) return null;
  if (siteUrl) {
    let host: string | null = null;
    try {
      host = new URL(siteUrl).hostname.toLowerCase();
    } catch {
      host = null;
    }
    if (host && domains.includes(host)) return `https://${host}/`;
  }
  const def = `${project}.vercel.app`;
  if (domains.includes(def)) return `https://${def}/`;
  return `https://${domains.find((d) => d.endsWith('.vercel.app')) ?? domains[0]}/`;
}

/** Lista plana (caminho → sha) da árvore de arquivos de uma implantação. */
export function flattenVercelFiles(nodes: readonly VcFileNode[], prefix = ''): { path: string; hash: string }[] {
  const out: { path: string; hash: string }[] = [];
  for (const n of nodes) {
    const p = prefix ? `${prefix}/${n.name}` : n.name;
    if (n.type === 'directory') out.push(...flattenVercelFiles(n.children ?? [], p));
    else if (n.uid) out.push({ path: p, hash: n.uid });
  }
  return out;
}

async function uploadFile(
  t: Transport,
  ctx: DeployContext,
  auth: string,
  sha: string,
  bytes: Uint8Array,
): Promise<void> {
  const r = await t.request({
    method: 'POST',
    url: `${API}/v2/files`,
    headers: {
      authorization: auth,
      'content-type': 'application/octet-stream',
      'x-vercel-digest': sha,
      accept: 'application/json',
    },
    body: bytes,
    ...(ctx.signal ? { signal: ctx.signal } : {}),
  });
  if (r.status !== 200 && r.status !== 201) throw responseError(ctx, 'vercel', r, parseJson(r.body));
}

export const vercelDriver: DeployDriver<VercelTarget> = {
  kind: 'vercel',

  async connect(input, ctx) {
    const token = checkConnectToken(ctx, input);
    const t = ctx.transport('vercel');
    const r = await callJson<{ user?: { id?: string; username?: string } }>(
      t,
      ctx,
      'GET',
      `${API}/v2/user`,
      bearer(token),
    );
    const username = r.json?.user?.username;
    if (!username || !/^[A-Za-z0-9_-]{1,64}$/.test(username))
      throw deployError(
        ctx.redactor,
        'connect.invalid',
        'A Vercel não disse de quem é o token.',
        'Crie um token novo.',
      );
    const meta: CredentialMeta = {
      account: `vercel:${username}`,
      host: 'vercel',
      login: username,
      last4: last4(token),
      expiresAt: null,
      scopesOk: true,
      problems: [],
      savedAt: nowOf(ctx).toISOString(),
    };
    await ctx.credentials.save(meta.account, token, meta);
    return meta;
  },

  async plan(input: PlanInput<VercelTarget>, ctx) {
    const { target } = input;
    const token = await secretFor(ctx, target.account);
    const auth = bearer(token);
    const t = ctx.transport('vercel');

    const local = await localSite(input.siteDir, 'vercel');
    assertVnboboSite(ctx, local);
    const project = await callJson<VcProject>(
      t,
      ctx,
      'GET',
      `${API}/v9/projects/${encodeURIComponent(target.project)}`,
      auth,
      {
        ok: [200, 404],
        resource: target.project,
      },
    );
    const exists = project.status === 200;
    const foreign = exists && (project.json?.framework != null || project.json?.link != null);
    // A versão no ar e as cópias vêm SÓ de um domínio que a API informou (nunca do `siteUrl` do publish.json).
    const copiesFrom = exists
      ? vercelCopiesOrigin(target.project, vercelProductionDomains(project.json), target.siteUrl)
      : null;
    const siteUrl = target.siteUrl ?? copiesFrom ?? `https://${target.project}.vercel.app/`;
    let head: string | null = null;
    let remote: HashedFile[] = [];
    if (exists && project.json?.id) {
      const deps = await callJson<{ deployments?: { uid?: string }[] }>(
        t,
        ctx,
        'GET',
        `${API}/v6/deployments?projectId=${encodeURIComponent(project.json.id)}&target=production&limit=1&state=READY`,
        auth,
        { resource: target.project },
      );
      head = deps.json?.deployments?.[0]?.uid ?? null;
      if (head) {
        const files = await callJson<VcFileNode[]>(
          t,
          ctx,
          'GET',
          `${API}/v6/deployments/${encodeURIComponent(head)}/files`,
          auth,
          {
            resource: target.project,
          },
        );
        remote = flattenVercelFiles(Array.isArray(files.json) ? files.json : []).map((f) => ({ ...f, size: 0 }));
      }
    }
    const liveBj = copiesFrom ? await fetchLiveBuildJson(ctx, copiesFrom) : null;
    const publishedBytes = liveBj ?? input.publishedBuildJson ?? null;
    const cited = citedByBuildJson(publishedBytes);
    const localPaths = new Set(local.files.map((f) => f.path));
    const missingCited = cited ? [...cited].filter((p) => !localPaths.has(p)) : [];
    const copies =
      missingCited.length && copiesFrom
        ? await fetchPublishedCopies(ctx, copiesFrom, missingCited, (b) => sha1Hex(b))
        : [];
    // a listagem da Vercel não traz o tamanho: o dos protegidos vem da cópia baixada do site no ar
    const sizes = new Map(copies.map((c) => [c.path, c.size]));
    remote = remote.map((f) => ({ ...f, size: sizes.get(f.path) ?? f.size }));
    const remotePaths = new Set(remote.map((f) => f.path));

    const added = copies.filter((c) => !remotePaths.has(c.path));
    const warnings: PlanWarning[] = [WARN.accountWide('a Vercel'), WARN.rights()];
    if (added.length && copiesFrom) warnings.push(WARN.publishedCopies(added.length, copiesFrom));
    if (liveBj && input.publishedBuildJson && sha256Hex(liveBj) !== sha256Hex(input.publishedBuildJson))
      warnings.push(WARN.changedOutside('o build.json no ar não é o da última publicação deste computador'));
    const meta = (await ctx.credentials.list()).find((m) => m.account === target.account);
    const data: VcPlanData = { siteUrl, copiesFrom, buildJsonSha256: local.buildJsonSha256 ?? '' };
    const plan = planDeploy({
      target,
      local: { files: local.files, excluded: local.excluded, digest: local.digest },
      remote: { head, files: remote.filter((f) => !cited?.has(f.path) || sizes.has(f.path) || localPaths.has(f.path)) },
      published: cited ? { cited, available: added } : null,
      destination: {
        kind: 'vercel',
        host: 'vercel',
        account: target.account,
        ...(meta?.login ? { login: meta.login } : {}),
        project: target.project,
      },
      siteUrl,
      hideFromSearch: input.hideFromSearch,
      visibility: 'public',
      foreign: foreign
        ? { files: 0, needsTypedConfirm: true, confirmName: target.project }
        : { files: 0, needsTypedConfirm: false },
      warnings,
      driverData: data as unknown as Record<string, unknown>,
    });
    assertWithinLimits(
      ctx,
      plan,
      'Publique este jogo no GitHub Pages ou no Cloudflare (a Vercel grátis aceita até 100 MB por publicação).',
    );
    return plan;
  },

  async commit(plan: DeployPlan, input: PlanInput<VercelTarget>, ctx, onEvent) {
    const emit = emitter(ctx, onEvent);
    return guardCommit(ctx, emit, async () => {
      const { target } = input;
      assertPlanFor(ctx, plan, 'vercel', target.id);
      assertWithinLimits(ctx, plan, 'Publique este jogo no GitHub Pages ou no Cloudflare.');
      const data = plan.driverData as unknown as VcPlanData;
      const token = await secretFor(ctx, target.account);
      const auth = bearer(token);
      const t = ctx.transport('vercel');
      const now = nowOf(ctx);
      const sleep = sleepOf(ctx);
      const isProtected = new Set(plan.protectedByPublished);
      const content = async (f: HashedFile): Promise<Uint8Array> => {
        if (!isProtected.has(f.path)) {
          const b = await readSiteFile(input.siteDir, f.path);
          if (sha1Hex(b) !== f.hash)
            throw deployError(
              ctx.redactor,
              'site.changed',
              'O site mudou depois do resumo.',
              'Peça o resumo de novo e confirme.',
            );
          return b;
        }
        const r = data.copiesFrom ? await (ctx.live ?? createLiveClient()).get(`${data.copiesFrom}${f.path}`) : null;
        if (!r || r.status !== 200 || sha1Hex(r.body) !== f.hash)
          throw deployError(
            ctx.redactor,
            'site.changed',
            'Um arquivo da versão no ar sumiu.',
            'Peça o resumo de novo.',
          );
        return r.body;
      };

      // O fluxo da própria Vercel: pede a implantação com a lista inteira; ela responde `missing_files` com o que
      // AINDA não tem (a conta inteira guarda por SHA-1) — só isso viaja; depois pede de novo. Uma queda no meio deixa
      // os arquivos já enviados lá: a próxima publicação manda só o que faltou.
      emit.step('activate', 'Criando a implantação…');
      const body = {
        name: target.project,
        project: target.project,
        target: 'production',
        files: plan.finalFiles.map((f) => ({ file: f.path, sha: f.hash, size: f.size })),
        projectSettings: { framework: null },
      };
      const deploy = async () =>
        t.request({
          method: 'POST',
          url: `${API}/v13/deployments?skipAutoDetectionConfirmation=1`,
          headers: { authorization: auth, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(body),
        });
      type DeployReply = { id?: string; readyState?: string; error?: { code?: string; missing?: string[] } } | null;
      const byHash = new Map(plan.finalFiles.map((f) => [f.hash, f]));
      const total = plan.transfer.reduce((s, f) => s + f.size, 0);
      let sent = 0;
      let r = await deploy();
      let j = parseJson(r.body) as DeployReply;
      for (let round = 0; round < 3 && r.status === 400 && j?.error?.code === 'missing_files'; round++) {
        const missing = (j.error.missing ?? []).filter((sha) => byHash.has(sha));
        if (round === 0) emit.step('upload', `Enviando ${missing.length} arquivo(s) para a Vercel…`);
        else emit.log(`A Vercel pediu ${missing.length} arquivo(s) de novo.`);
        for (const sha of missing) {
          const f = byHash.get(sha) as HashedFile;
          await uploadFile(t, ctx, auth, sha, await content(f));
          sent += f.size;
          emit.progress(sent, Math.max(total, sent));
        }
        r = await deploy();
        j = parseJson(r.body) as DeployReply;
      }
      if (r.status < 200 || r.status >= 300 || !j?.id) throw responseError(ctx, 'vercel', r, j, target.project);
      const id = j.id;

      emit.step('wait', 'A Vercel está montando o site…');
      let state = j.readyState ?? 'QUEUED';
      for (
        let i = 0;
        i < DEPLOY_CONFIG.pagesPollMax && state !== 'READY' && state !== 'ERROR' && state !== 'CANCELED';
        i++
      ) {
        await sleep(DEPLOY_CONFIG.pagesPollIntervalMs);
        const s = await callJson<{ readyState?: string }>(
          t,
          ctx,
          'GET',
          `${API}/v13/deployments/${encodeURIComponent(id)}`,
          auth,
        );
        state = s.json?.readyState ?? state;
      }
      if (state === 'ERROR' || state === 'CANCELED')
        throw deployError(
          ctx.redactor,
          'vercel.buildFailed',
          'A Vercel não conseguiu montar o site.',
          'Publique de novo.',
        );

      emit.step('verify', 'Conferindo o site no ar…');
      const live =
        state === 'READY' &&
        (await liveCheck(ctx, data.siteUrl, data.buildJsonSha256, 6, DEPLOY_CONFIG.pagesPollIntervalMs));
      if (live) {
        const bj = readLocalBuildJson(input.siteDir);
        if (bj && sha256Hex(bj) === data.buildJsonSha256) writePublishedCopy(ctx, input, bj);
      }
      if (!live) emit.log('A Vercel ainda está montando: o link já vale em instantes.');
      const result = {
        siteUrl: data.siteUrl,
        live,
        last: {
          at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          ...(/^[A-Za-z0-9_.:-]{1,128}$/.test(id) ? { deployment: id } : {}),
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
