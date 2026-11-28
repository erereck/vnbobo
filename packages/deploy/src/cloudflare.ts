/**
 * Cloudflare — Workers com arquivos estáticos (F7_DESENHO §6) — D1 marco 2 (17/10/2026).
 *
 * - **Conectar**: `GET /user/tokens/verify` (ativo, validade), `GET /accounts` (a conta: a escolhida ou a única) e
 *   `GET /accounts/{id}/workers/scripts` (a permissão "Workers Scripts" responde). O token vale para a CONTA inteira
 *   (aviso no plano).
 * - **Plano**: subdomínio `workers.dev` (`GET …/workers/subdomain`; ausente → "crie uma vez no painel"); o script
 *   (`GET …/workers/scripts/{nome}/settings`: existe sem a etiqueta `novelo` → `foreign`, nome digitado); o
 *   `build.json` publicado lido do site no ar sem credencial — SÓ do `https://<script>.<subdomínio>.workers.dev/` que
 *   a API informa, nunca do `siteUrl` do `publish.json` (os citados que não estão aqui são baixados de lá para
 *   continuar no manifesto, com o aviso `publishedCopies` dizendo quantos e de onde); a SESSÃO de envio com o
 *   manifesto (`/caminho → { hash, size }`, hash = 32 hex do SHA-256
 *   de `base64(conteúdo) + extensão`) diz o que FALTA (`buckets`) — `bytesOnWire` exato. O `jwt` entra no redator.
 * - **Envio**: sessão nova (a verdade do momento), cada bucket por `POST …/workers/assets/upload?base64=true`
 *   (multipart, `Bearer <jwt>`), o `jwt` de conclusão (redator) no `PUT …/workers/scripts/{nome}` com
 *   `assets.config` e a etiqueta `novelo`, SEM código; se a API recusar sem `main_module`, o Worker MÍNIMO de reserva
 *   `export default { fetch: (r, env) => env.ASSETS.fetch(r) }`. 1ª vez: liga o endereço `workers.dev` do script.
 *   Sem nada faltando a sessão já devolve o `jwt` de conclusão: 0 arquivos enviados (o `keep_assets` não é usado —
 *   a API não lista o que está no ar, e a sessão vazia dá o manifesto exato).
 *
 * Os caminhos e campos da API seguem a documentação de 17/10/2026 (`developers.cloudflare.com/workers/static-assets/
 * direct-upload/`); a conferência contra a Cloudflare de verdade é MANUAL (AC1 d).
 */
import { randomBytes } from 'node:crypto';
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
  WARN,
  writePublishedCopy,
} from './common.ts';
import { DEPLOY_CONFIG } from './config.ts';
import type { DeployContext, DeployDriver, PlanInput } from './driver.ts';
import { deployError } from './errors.ts';
import { planDeploy } from './plan.ts';
import { citedByBuildJson, cloudflareAssetHash, mimeOf, readSiteFile, sha256Hex, readLocalBuildJson } from './site.ts';
import { createLiveClient, type Transport } from './transport.ts';
import type { CloudflareWorkersTarget, CredentialMeta, DeployPlan, HashedFile, PlanWarning } from './types.ts';

const API = 'https://api.cloudflare.com/client/v4';

/**
 * Etiqueta que marca um script criado pelo VNbobo (o que não tem = `foreign`). W19 (rename): continua `novelo` — os
 * Workers publicados antes do rename têm esta etiqueta, e um VNbobo que gravasse outra faria o VNbobo de antes (e o
 * próprio, sem a lista abaixo) pedir o nome digitado para republicar o mesmo jogo.
 */
export const SCRIPT_TAG = 'novelo';
/** Etiquetas reconhecidas como "criado por nós" (a gravada + o nome novo, se um dia passar a ser gravado). */
export const OWN_SCRIPT_TAGS: readonly string[] = [SCRIPT_TAG, 'vnbobo'];

/** Worker MÍNIMO de reserva (só quando a API recusa o envio sem código). */
export const FALLBACK_WORKER = 'export default { fetch: (r, env) => env.ASSETS.fetch(r) };\n';
export const FALLBACK_WORKER_NAME = 'vnbobo-worker.js';

/** Data de compatibilidade fixa dos scripts do VNbobo. */
export const COMPATIBILITY_DATE = '2026-10-01';

interface CfEnvelope<T> {
  readonly success?: boolean;
  readonly result?: T;
  readonly errors?: readonly { code?: number; message?: string }[];
}

interface CfPlanData {
  readonly accountId: string;
  readonly subdomain: string;
  readonly exists: boolean;
  readonly siteUrl: string;
  /** De onde vêm a versão publicada e as cópias: o `workers.dev` do subdomínio que a API informou (nunca o `publish.json`). */
  readonly copiesFrom: string;
  readonly buildJsonSha256: string;
}

const bearer = (token: string): string => `Bearer ${token}`;

/** Subdomínio `workers.dev` da conta (um rótulo de DNS) — conferido antes de virar endereço. */
const WORKERS_SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Endereço `workers.dev` de um script (`https://<script>.<subdomínio>.workers.dev/`) — vem da HOSPEDAGEM (o subdomínio
 * é o que a API informa; o script é o próprio alvo), por isso é dele que o plano baixa a versão no ar.
 */
export const workersDevUrl = (script: string, subdomain: string): string =>
  `https://${script}.${subdomain}.workers.dev/`;

/** Manifesto do envio de estáticos: `/caminho → { hash, size }`. */
export function assetManifest(files: readonly HashedFile[]): Record<string, { hash: string; size: number }> {
  const out: Record<string, { hash: string; size: number }> = {};
  for (const f of files) out[`/${f.path}`] = { hash: f.hash, size: f.size };
  return out;
}

/** Corpo multipart (`form-data`) a partir de partes prontas. */
export function multipart(
  parts: readonly { name: string; filename?: string; type: string; body: Uint8Array | string }[],
): {
  body: Buffer;
  contentType: string;
} {
  const boundary = `----vnbobo${randomBytes(12).toString('hex')}`;
  const chunks: Buffer[] = [];
  for (const p of parts) {
    const disp = `form-data; name="${p.name}"${p.filename !== undefined ? `; filename="${p.filename}"` : ''}`;
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: ${disp}\r\nContent-Type: ${p.type}\r\n\r\n`, 'utf8'),
    );
    chunks.push(typeof p.body === 'string' ? Buffer.from(p.body, 'utf8') : Buffer.from(p.body));
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function uploadSession(
  t: Transport,
  ctx: DeployContext,
  auth: string,
  accountId: string,
  script: string,
  files: readonly HashedFile[],
): Promise<{ jwt: string; buckets: string[][] }> {
  const r = await callJson<CfEnvelope<{ jwt?: string; buckets?: string[][] }>>(
    t,
    ctx,
    'POST',
    `${API}/accounts/${accountId}/workers/scripts/${script}/assets-upload-session`,
    auth,
    { body: { manifest: assetManifest(files) }, resource: script },
  );
  const jwt = r.json?.result?.jwt;
  if (!jwt)
    throw deployError(
      ctx.redactor,
      'cloudflare.session',
      'A Cloudflare não abriu a sessão de envio.',
      'Publique de novo.',
    );
  ctx.redactor.add(jwt);
  return { jwt, buckets: (r.json?.result?.buckets ?? []).filter((b) => Array.isArray(b) && b.length > 0) };
}

export const cloudflareDriver: DeployDriver<CloudflareWorkersTarget> = {
  kind: 'cloudflare-workers',

  async connect(input, ctx) {
    const token = checkConnectToken(ctx, input);
    const t = ctx.transport('cloudflare');
    const auth = bearer(token);
    let expiresAt: string | null = null;
    const verify = await callJson<CfEnvelope<{ status?: string; expires_on?: string }>>(
      t,
      ctx,
      'GET',
      `${API}/user/tokens/verify`,
      auth,
      { ok: [200, 401, 403] },
    );
    if (verify.status === 200) {
      if (verify.json?.result?.status && verify.json.result.status !== 'active')
        throw deployError(
          ctx.redactor,
          'token.invalid',
          'A Cloudflare diz que este token não está ativo.',
          'Crie um token novo (My Profile › API Tokens) e conecte de novo.',
        );
      expiresAt = verify.json?.result?.expires_on ?? null;
    }
    const accounts = await callJson<CfEnvelope<{ id?: string; name?: string }[]>>(
      t,
      ctx,
      'GET',
      `${API}/accounts`,
      auth,
    );
    const list = (accounts.json?.result ?? []).filter((a): a is { id: string; name?: string } =>
      /^[0-9a-f]{32}$/.test(a.id ?? ''),
    );
    const chosen = input.accountId
      ? list.find((a) => a.id === input.accountId)
      : list.length === 1
        ? list[0]
        : undefined;
    if (!chosen)
      throw deployError(
        ctx.redactor,
        'connect.chooseAccount',
        list.length
          ? `O token alcança ${list.length} contas da Cloudflare (${list.map((a) => a.name ?? a.id).join(', ')}).`
          : 'O token não alcança nenhuma conta da Cloudflare.',
        list.length ? 'Escolha a conta e conecte de novo.' : 'Crie o token com a permissão "Workers Scripts: Edit".',
      );
    const scripts = await callJson(t, ctx, 'GET', `${API}/accounts/${chosen.id}/workers/scripts`, auth, {
      ok: [200, 403],
    });
    const problems: string[] = [];
    if (scripts.status === 403) problems.push('O token não tem a permissão "Workers Scripts: Edit".');
    const meta: CredentialMeta = {
      account: `cloudflare:${chosen.id}`,
      host: 'cloudflare',
      login: chosen.name ?? chosen.id,
      accountId: chosen.id,
      last4: last4(token),
      expiresAt,
      scopesOk: problems.length === 0,
      problems,
      savedAt: nowOf(ctx).toISOString(),
    };
    await ctx.credentials.save(meta.account, token, meta);
    return meta;
  },

  async plan(input: PlanInput<CloudflareWorkersTarget>, ctx) {
    const { target } = input;
    const token = await secretFor(ctx, target.account);
    const auth = bearer(token);
    const t = ctx.transport('cloudflare');
    const accountId = target.account.slice('cloudflare:'.length);

    const sub = await callJson<CfEnvelope<{ subdomain?: string }>>(
      t,
      ctx,
      'GET',
      `${API}/accounts/${accountId}/workers/subdomain`,
      auth,
      { ok: [200, 404] },
    );
    const rawSubdomain = sub.status === 200 ? sub.json?.result?.subdomain : undefined;
    if (!rawSubdomain)
      throw deployError(
        ctx.redactor,
        'cloudflare.noSubdomain',
        'Falta criar o subdomínio workers.dev da sua conta na Cloudflare.',
        'No painel da Cloudflare, abra Workers & Pages e crie o subdomínio (uma vez só); depois publique de novo.',
      );
    const subdomain = String(rawSubdomain).toLowerCase();
    if (!WORKERS_SUBDOMAIN_RE.test(subdomain))
      throw deployError(
        ctx.redactor,
        'host.unexpected',
        'A Cloudflare respondeu um subdomínio workers.dev em formato inesperado.',
        'Publique de novo; se continuar, avise quem cuida do VNbobo.',
      );
    const settings = await callJson<CfEnvelope<{ tags?: string[] }>>(
      t,
      ctx,
      'GET',
      `${API}/accounts/${accountId}/workers/scripts/${target.script}/settings`,
      auth,
      { ok: [200, 404], resource: target.script },
    );
    const exists = settings.status === 200;
    const tags = settings.json?.result?.tags ?? [];
    const foreign = exists && !tags.some((t) => OWN_SCRIPT_TAGS.includes(t));
    // A versão no ar e as cópias vêm SÓ do endereço que a hospedagem dá (o `siteUrl` do publish.json é dado não
    // confiável: um build.json servido por outro endereço injetaria arquivos na implantação do usuário).
    const copiesFrom = workersDevUrl(target.script, subdomain);
    const siteUrl = target.siteUrl ?? copiesFrom;

    const local = await localSite(input.siteDir, 'cloudflare-workers');
    assertVnboboSite(ctx, local);
    const liveBj = exists ? await fetchLiveBuildJson(ctx, copiesFrom) : null;
    const publishedBytes = liveBj ?? input.publishedBuildJson ?? null;
    const cited = citedByBuildJson(publishedBytes);
    const localPaths = new Set(local.files.map((f) => f.path));
    const missingCited = cited ? [...cited].filter((p) => !localPaths.has(p)) : [];
    const available = missingCited.length
      ? await fetchPublishedCopies(ctx, copiesFrom, missingCited, (b, p) => cloudflareAssetHash(b, p))
      : [];
    const session = await uploadSession(t, ctx, auth, accountId, target.script, [...local.files, ...available]);

    const warnings: PlanWarning[] = [WARN.accountWide('a Cloudflare'), WARN.rights()];
    if (available.length) warnings.push(WARN.publishedCopies(available.length, copiesFrom));
    if (liveBj && input.publishedBuildJson && sha256Hex(liveBj) !== sha256Hex(input.publishedBuildJson))
      warnings.push(WARN.changedOutside('o build.json no ar não é o da última publicação deste computador'));
    const meta = (await ctx.credentials.list()).find((m) => m.account === target.account);
    const exp = WARN.tokenExpiring(meta?.expiresAt, nowOf(ctx));
    if (exp) warnings.push(exp);
    const data: CfPlanData = {
      accountId,
      subdomain,
      exists,
      siteUrl,
      copiesFrom,
      buildJsonSha256: local.buildJsonSha256 ?? '',
    };
    const plan = planDeploy({
      target,
      local: { files: local.files, excluded: local.excluded, digest: local.digest },
      remote: { head: liveBj ? sha256Hex(liveBj) : null, files: null, missing: session.buckets.flat() },
      published: cited ? { cited, available } : null,
      destination: {
        kind: 'cloudflare-workers',
        host: 'cloudflare',
        account: target.account,
        ...(meta?.login ? { login: meta.login } : {}),
        accountId,
        script: target.script,
      },
      siteUrl,
      hideFromSearch: input.hideFromSearch,
      visibility: 'public',
      foreign: foreign
        ? { files: 0, needsTypedConfirm: true, confirmName: target.script }
        : { files: 0, needsTypedConfirm: false },
      warnings,
      driverData: data as unknown as Record<string, unknown>,
    });
    assertWithinLimits(ctx, plan, 'Diminua os arquivos grandes demais (músicas/vídeos) e gere o site de novo.');
    return plan;
  },

  async commit(plan: DeployPlan, input: PlanInput<CloudflareWorkersTarget>, ctx, onEvent) {
    const emit = emitter(ctx, onEvent);
    return guardCommit(ctx, emit, async () => {
      const { target } = input;
      assertPlanFor(ctx, plan, 'cloudflare-workers', target.id);
      assertWithinLimits(ctx, plan, 'Diminua os arquivos grandes demais e gere o site de novo.');
      const data = plan.driverData as unknown as CfPlanData;
      const token = await secretFor(ctx, target.account);
      const auth = bearer(token);
      const t = ctx.transport('cloudflare');
      const now = nowOf(ctx);
      const base = `${API}/accounts/${data.accountId}/workers`;

      emit.step('check', 'Abrindo o envio na Cloudflare…');
      const session = await uploadSession(t, ctx, auth, data.accountId, target.script, plan.finalFiles);
      const byHash = new Map<string, HashedFile>();
      const isProtected = new Set(plan.protectedByPublished);
      for (const f of plan.finalFiles) {
        const had = byHash.get(f.hash);
        if (!had || (isProtected.has(had.path) && !isProtected.has(f.path))) byHash.set(f.hash, f);
      }
      const localPaths = new Set(plan.upload.map((f) => f.path).concat(plan.keep));
      const content = async (f: HashedFile): Promise<Uint8Array> => {
        if (!isProtected.has(f.path) && localPaths.has(f.path)) {
          const b = await readSiteFile(input.siteDir, f.path);
          if (cloudflareAssetHash(b, f.path) !== f.hash) throw siteChanged(ctx);
          return b;
        }
        const r = await (ctx.live ?? createLiveClient()).get(`${data.copiesFrom}${f.path}`);
        if (r.status !== 200 || cloudflareAssetHash(r.body, f.path) !== f.hash) throw siteChanged(ctx);
        return r.body;
      };

      let completion = session.jwt;
      const total = session.buckets.reduce((s, b) => s + b.reduce((x, h) => x + (byHash.get(h)?.size ?? 0), 0), 0);
      emit.step('upload', `Enviando ${session.buckets.flat().length} arquivo(s) para a Cloudflare…`);
      let sent = 0;
      for (const bucket of session.buckets) {
        const parts = [];
        for (const h of bucket) {
          const f = byHash.get(h);
          if (!f)
            throw deployError(
              ctx.redactor,
              'cloudflare.unknownHash',
              'A Cloudflare pediu um arquivo que não está no site.',
              'Publique de novo.',
            );
          const bytes = await content(f);
          parts.push({ name: h, filename: h, type: mimeOf(f.path), body: Buffer.from(bytes).toString('base64') });
          sent += f.size;
        }
        const mp = multipart(parts);
        const up = await t.request({
          method: 'POST',
          url: `${base}/assets/upload?base64=true`,
          headers: { authorization: bearer(session.jwt), 'content-type': mp.contentType, accept: 'application/json' },
          body: mp.body,
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        });
        const uj = parseJson(up.body) as CfEnvelope<{ jwt?: string }> | null;
        if (up.status !== 200 && up.status !== 201) throw responseError(ctx, 'cloudflare', up, uj, target.script);
        const jwt = uj?.result?.jwt;
        if (jwt) {
          ctx.redactor.add(jwt);
          completion = jwt;
        }
        emit.progress(sent, total);
      }

      emit.step('activate', 'Ativando a versão nova…');
      const putScript = async (withCode: boolean) => {
        const metadata = {
          ...(withCode ? { main_module: FALLBACK_WORKER_NAME, bindings: [{ type: 'assets', name: 'ASSETS' }] } : {}),
          compatibility_date: COMPATIBILITY_DATE,
          assets: { jwt: completion, config: { html_handling: 'auto-trailing-slash', not_found_handling: 'none' } },
          tags: [SCRIPT_TAG],
        };
        const parts: { name: string; filename?: string; type: string; body: string }[] = [
          { name: 'metadata', type: 'application/json', body: JSON.stringify(metadata) },
        ];
        if (withCode)
          parts.push({
            name: FALLBACK_WORKER_NAME,
            filename: FALLBACK_WORKER_NAME,
            type: 'application/javascript+module',
            body: FALLBACK_WORKER,
          });
        const mp = multipart(parts);
        return t.request({
          method: 'PUT',
          url: `${base}/scripts/${target.script}`,
          headers: { authorization: auth, 'content-type': mp.contentType, accept: 'application/json' },
          body: mp.body,
        });
      };
      let put = await putScript(false);
      let usedFallback = false;
      if (put.status === 400 || put.status === 422) {
        usedFallback = true;
        put = await putScript(true);
      }
      const putJson = parseJson(put.body) as CfEnvelope<{ id?: string; etag?: string }> | null;
      if (put.status < 200 || put.status >= 300) throw responseError(ctx, 'cloudflare', put, putJson, target.script);
      if (usedFallback) emit.log('A Cloudflare pediu um código de Worker: usei o Worker mínimo do VNbobo.');
      if (!data.exists)
        await callJson(t, ctx, 'POST', `${base}/scripts/${target.script}/subdomain`, auth, {
          body: { enabled: true },
          resource: target.script,
        });

      emit.step('verify', 'Conferindo o site no ar…');
      const live = await liveCheck(ctx, data.siteUrl, data.buildJsonSha256, 6, DEPLOY_CONFIG.pagesPollIntervalMs);
      if (live) {
        const bj = readLocalBuildJson(input.siteDir);
        if (bj && sha256Hex(bj) === data.buildJsonSha256) writePublishedCopy(ctx, input, bj);
      }
      if (!live) emit.log('A Cloudflare ainda está espalhando a versão nova: o link já vale em instantes.');
      const deployment = putJson?.result?.etag ?? putJson?.result?.id;
      const result = {
        siteUrl: data.siteUrl,
        live,
        last: {
          at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
          ...(deployment && /^[A-Za-z0-9_.:-]{1,128}$/.test(deployment) ? { deployment } : {}),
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

function siteChanged(ctx: DeployContext): Error {
  return deployError(
    ctx.redactor,
    'site.changed',
    'O site mudou depois do resumo (um arquivo foi gerado de novo).',
    'Peça o resumo de novo e confirme.',
  );
}
