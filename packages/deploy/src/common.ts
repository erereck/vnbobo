/**
 * Peças comuns dos motoristas (D1, 17/10/2026): eventos REDIGIDOS, segredo do cofre, pedidos JSON com a frase de
 * erro, o site local de um alvo, a conferência "no ar" (sem credencial), limites e avisos padronizados.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BUILD_MANIFEST_FILE, publishedCopyRelPath } from './config.ts';
import type { ConnectInput, DeployContext, PlanInput } from './driver.ts';
import { DeployError, deployError, externalText, HOST_MESSAGE_MAX, httpError, retryAtFrom } from './errors.ts';
import { limitRefusals } from './plan.ts';
import { partitionForTarget, type ExclusionOptions } from './rules.ts';
import { filesDigest, hashFiles, listSiteFiles, localCitations, readLocalBuildJson, sha256Hex } from './site.ts';
import { createLiveClient, type HttpMethod, type Transport, type TransportResponse } from './transport.ts';
import type {
  AccountKey,
  DeployEvent,
  DeployPlan,
  DeployStep,
  ExcludedFile,
  HashedFile,
  HostId,
  PlanWarning,
  Redactor,
  SiteFile,
  TargetKind,
} from './types.ts';

export const nowOf = (ctx: DeployContext): Date => (ctx.now ? ctx.now() : new Date());

export const sleepOf =
  (ctx: DeployContext) =>
  (ms: number): Promise<void> =>
    ctx.sleep ? ctx.sleep(ms) : new Promise((r) => setTimeout(r, ms));

/** Emissor de eventos que REDIGE todo texto antes de sair (NDJSON da rota, saída da CLI). */
export interface Emitter {
  step(step: DeployStep, message: string): void;
  progress(sent: number, total: number): void;
  log(message: string): void;
  done(siteUrl: string | null, live: boolean): void;
  failed(e: DeployError): void;
}

export function emitter(ctx: DeployContext, onEvent: (e: DeployEvent) => void): Emitter {
  const r = (s: string): string => ctx.redactor.redact(s);
  const send = (e: DeployEvent): void => {
    try {
      onEvent(e);
    } catch {
      // quem escuta não derruba a publicação
    }
  };
  return {
    step: (step, message) => send({ type: 'step', step, message: r(message) }),
    progress: (sent, total) => send({ type: 'progress', sent, total }),
    log: (message) => {
      const m = r(message);
      ctx.log?.(m);
      send({ type: 'log', message: m });
    },
    done: (siteUrl, live) => send({ type: 'done', siteUrl, live }),
    failed: (e) => send({ type: 'failed', code: e.code, message: r(e.message), whatToDo: r(e.whatToDo) }),
  };
}

/** Executa o `commit` e transforma QUALQUER erro em `DeployError` redigido + evento `failed`. */
export async function guardCommit<T>(ctx: DeployContext, emit: Emitter, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const err =
      e instanceof DeployError
        ? deployError(ctx.redactor, e.code, e.message, e.whatToDo, {
            ...(e.httpStatus !== undefined ? { httpStatus: e.httpStatus } : {}),
            ...(e.retryAt !== undefined ? { retryAt: e.retryAt } : {}),
          })
        : deployError(
            ctx.redactor,
            'internal',
            `Erro inesperado na publicação: ${externalText(ctx.redactor, e instanceof Error ? e.message : String(e), HOST_MESSAGE_MAX)}`,
            'Publique de novo; se continuar, avise quem cuida do VNbobo.',
          );
    emit.failed(err);
    throw err;
  }
}

/** O segredo da conta no cofre DESTE PC — ausente = "configurar de novo" (o `publish.json` pode ter vindo de outro PC). */
export async function secretFor(ctx: DeployContext, account: AccountKey): Promise<string> {
  const s = await ctx.credentials.read(account);
  if (!s)
    throw deployError(
      ctx.redactor,
      'account.missing',
      'Esta conta de publicação não está conectada neste computador.',
      'Abra Contas de publicação e conecte a conta de novo (o publish.json pode ter vindo de outro computador).',
    );
  ctx.redactor.add(s);
  return s;
}

/** Confere o token recebido no `connect` (registra no redator ANTES de qualquer coisa). */
export function checkConnectToken(ctx: DeployContext, input: ConnectInput): string {
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (token) ctx.redactor.add(token);
  if (token.length < 20)
    throw deployError(
      ctx.redactor,
      'token.invalid',
      'O token colado está vazio ou incompleto.',
      'Copie o token inteiro e cole de novo.',
    );
  return token;
}

export const last4 = (token: string): string => token.slice(-4);

export interface JsonResponse<T = unknown> {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly json: T;
  readonly raw: TransportResponse;
}

export function parseJson(body: Uint8Array): unknown {
  if (!body.length) return null;
  try {
    return JSON.parse(Buffer.from(body).toString('utf8'));
  } catch {
    return null;
  }
}

/** Mensagem curta de um corpo de erro JSON (GitHub `message`, Cloudflare `errors[].message`, Vercel `error.message`). */
export function hostMessage(json: unknown): string | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const o = json as Record<string, unknown>;
  if (typeof o.message === 'string') return o.message;
  const err = o.error as Record<string, unknown> | undefined;
  if (err && typeof err.message === 'string') return err.message;
  const errs = o.errors;
  if (Array.isArray(errs) && errs[0] && typeof (errs[0] as { message?: unknown }).message === 'string')
    return (errs[0] as { message: string }).message;
  return undefined;
}

export interface CallOptions {
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  /** Códigos aceitos (o resto vira `httpError`). Padrão: 2xx. */
  readonly ok?: readonly number[];
  /** Nome do recurso na frase de erro. */
  readonly resource?: string;
}

/** Pedido JSON pelo transporte; status fora de `ok` → `httpError` (com limite de requisições e a mensagem redigida). */
export async function callJson<T = unknown>(
  t: Transport,
  ctx: DeployContext,
  method: HttpMethod,
  url: string,
  auth: string,
  options: CallOptions = {},
): Promise<JsonResponse<T>> {
  const headers: Record<string, string> = { accept: 'application/json', authorization: auth, ...options.headers };
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers['content-type'] = 'application/json';
  }
  const res = await t.request({
    method,
    url,
    headers,
    ...(body !== undefined ? { body } : {}),
    ...(ctx.signal ? { signal: ctx.signal } : {}),
  });
  const json = parseJson(res.body) as T;
  const ok = options.ok ? options.ok.includes(res.status) : res.status >= 200 && res.status < 300;
  if (!ok) throw responseError(ctx, t.host, res, json, options.resource);
  return { status: res.status, headers: res.headers, json, raw: res };
}

/** `httpError` de uma resposta (limite de requisições pelos cabeçalhos e pela mensagem). */
export function responseError(
  ctx: DeployContext,
  host: HostId,
  res: TransportResponse,
  json: unknown,
  resource?: string,
): DeployError {
  const msg = hostMessage(json);
  const rateLimited =
    res.headers['x-ratelimit-remaining'] === '0' ||
    res.headers['retry-after'] !== undefined ||
    /rate limit/i.test(msg ?? '');
  return httpError(ctx.redactor, host, res.status, {
    ...(resource !== undefined ? { resource } : {}),
    rateLimited,
    retryAt: retryAtFrom(res.headers, nowOf(ctx)),
    ...(msg !== undefined ? { hostMessage: msg } : {}),
  });
}

/** O site local para um alvo: arquivos, os que ficam de fora, hashes do alvo e o digest. */
export interface LocalSite {
  readonly all: readonly SiteFile[];
  readonly files: readonly HashedFile[];
  readonly excluded: readonly ExcludedFile[];
  readonly digest: string;
  readonly buildJson: Uint8Array | null;
  readonly buildJsonSha256: string | null;
}

export async function localSite(
  siteDir: string,
  kind: TargetKind,
  options: ExclusionOptions = {},
  onFile?: (f: HashedFile, bytes: Uint8Array) => void,
): Promise<LocalSite> {
  const all = listSiteFiles(siteDir);
  const cit = localCitations(siteDir);
  const opts: ExclusionOptions = {
    ...options,
    ...(cit.current ? { currentCited: cit.current } : {}),
    retained: cit.retained,
  };
  const { included, excluded } = partitionForTarget(kind, all, opts);
  const files = await hashFiles(siteDir, included, kind, onFile);
  const buildJson = readLocalBuildJson(siteDir);
  return {
    all,
    files,
    excluded,
    digest: filesDigest(files),
    buildJson,
    buildJsonSha256: buildJson ? sha256Hex(buildJson) : null,
  };
}

/** Recusa o site que não é um site VNbobo construído (sem `game/build.json`). */
export function assertVnboboSite(ctx: DeployContext, site: LocalSite): void {
  if (!site.buildJson)
    throw deployError(
      ctx.redactor,
      'site.missing',
      `A pasta do site não tem o ${BUILD_MANIFEST_FILE}: o site ainda não foi gerado.`,
      'Gere o site (Publicar › Só gerar a pasta) e tente de novo.',
    );
}

/** Limite estourado = recusa ANTES de enviar, com a frase do limite. */
export function assertWithinLimits(ctx: DeployContext, plan: DeployPlan, whatToDo: string): void {
  const refusals = limitRefusals(plan);
  if (refusals.length) throw deployError(ctx.redactor, 'limit.over', refusals.join(' '), whatToDo);
}

/** O `commit` só aceita o plano do mesmo alvo e o site sem mudança desde o plano. */
export function assertPlanFor(ctx: DeployContext, plan: DeployPlan, kind: TargetKind, targetId: string): void {
  if (plan.kind !== kind || plan.targetId !== targetId)
    throw deployError(ctx.redactor, 'plan.mismatch', 'Este resumo é de outro destino.', 'Peça o resumo de novo.');
}

export const SITE_CHANGED = (ctx: DeployContext): DeployError =>
  deployError(
    ctx.redactor,
    'site.changed',
    'O site mudou depois do resumo (um arquivo foi gerado de novo).',
    'Peça o resumo de novo e confirme.',
  );

/**
 * Conferência "no ar": `GET <siteUrl>game/build.json?v=<aleatório>` SEM credencial e compara o sha256 com o local.
 * Tenta até `attempts` vezes (espera `intervalMs` entre elas). `true` = no ar.
 */
export async function liveCheck(
  ctx: DeployContext,
  siteUrl: string,
  expectedSha256: string,
  attempts: number,
  intervalMs: number,
): Promise<boolean> {
  const live = ctx.live ?? createLiveClient();
  const sleep = sleepOf(ctx);
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(intervalMs);
    try {
      const v = Math.random().toString(36).slice(2, 10);
      const res = await live.get(`${siteUrl}${BUILD_MANIFEST_FILE}?v=${v}`, ctx.signal ? { signal: ctx.signal } : {});
      if (res.status === 200 && sha256Hex(res.body) === expectedSha256) return true;
    } catch {
      // ainda não respondeu: tenta de novo
    }
  }
  return false;
}

/**
 * Baixa do site no ar (SEM credencial) os arquivos citados pela versão publicada que não estão aqui.
 *
 * `origin` é SEMPRE um endereço que veio da HOSPEDAGEM (o `workers.dev` do subdomínio que a API do Cloudflare
 * informa, o domínio de produção que a API da Vercel informa) — nunca o `siteUrl` do `publish.json` (dado não
 * confiável): o hash é calculado sobre o conteúdo baixado, e o que vier daqui entra na implantação do usuário
 * (correção do verificador, 18/10/2026).
 */
export async function fetchPublishedCopies(
  ctx: DeployContext,
  origin: string,
  paths: readonly string[],
  hash: (bytes: Uint8Array, path: string) => string,
): Promise<HashedFile[]> {
  const live = ctx.live ?? createLiveClient();
  const out: HashedFile[] = [];
  for (const p of paths) {
    try {
      const res = await live.get(`${origin}${p}`, ctx.signal ? { signal: ctx.signal } : {});
      if (res.status === 200) out.push({ path: p, size: res.body.length, hash: hash(res.body, p) });
    } catch {
      // sem a cópia: o plano avisa (publishedMissing)
    }
  }
  return out;
}

/**
 * O `build.json` publicado lido do site no ar (sem credencial); `null` = não respondeu. `origin`: só endereço vindo da
 * HOSPEDAGEM (ver `fetchPublishedCopies`) — o que ele cita vira "protegido" e é copiado para a versão nova.
 */
export async function fetchLiveBuildJson(ctx: DeployContext, origin: string): Promise<Uint8Array | null> {
  const live = ctx.live ?? createLiveClient();
  try {
    const v = Math.random().toString(36).slice(2, 10);
    const res = await live.get(`${origin}${BUILD_MANIFEST_FILE}?v=${v}`, ctx.signal ? { signal: ctx.signal } : {});
    return res.status === 200 ? res.body : null;
  } catch {
    return null;
  }
}

/** Avisos que valem para todo alvo com rede. */
export const WARN = {
  rights: (): PlanWarning => ({
    code: 'rights',
    message:
      'Publicar coloca as músicas, imagens, fotos e nomes do jogo na internet para quem tiver o link. Mande o link só para quem vai jogar e peça licença aos amigos que aparecem.',
  }),
  accountWide: (host: 'a Cloudflare' | 'a Vercel'): PlanWarning => ({
    code: 'accountWideToken',
    message: `O token d${host} vale para a sua conta inteira lá (não só para este jogo).`,
  }),
  changedOutside: (what: string): PlanWarning => ({
    code: 'changedOutside',
    message: `O site foi alterado fora do VNbobo (${what}): publicar agora substitui o que está lá.`,
  }),
  publishedCopies: (count: number, origin: string): PlanWarning => ({
    code: 'publishedCopies',
    message:
      `${count} arquivo(s) da versão que está no ar não estão neste computador: serão copiados de ${origin} ` +
      '(o endereço que a hospedagem informa) para continuar disponíveis a quem estiver jogando.',
  }),
  tokenExpiring: (expiresAt: string | null | undefined, now: Date): PlanWarning | null => {
    if (!expiresAt) return null;
    const days = Math.floor((Date.parse(expiresAt) - now.getTime()) / 86_400_000);
    if (!Number.isFinite(days) || days > 14) return null;
    return {
      code: 'tokenExpiring',
      message:
        days < 0
          ? 'O token desta conta já venceu: conecte um token novo.'
          : `O token desta conta vence em ${days} dia(s): crie um novo antes (Contas de publicação).`,
    };
  },
};

/** Projeto seguro para virar pasta do cache (o id do projeto do VNbobo). */
const PROJECT_DIR_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

/**
 * Grava a CÓPIA do `build.json` publicado em `<cacheDir>/published/<projeto>/<alvo>.build.json` (F7_DESENHO §10) —
 * só depois do "No ar ✓", atômica. Sem `cacheDir` (ou com um nome que não serve de pasta) não grava. Devolve o
 * caminho gravado.
 */
export function writePublishedCopy(ctx: DeployContext, input: PlanInput, bytes: Uint8Array | null): string | null {
  if (!input.cacheDir || !bytes) return null;
  if (!PROJECT_DIR_RE.test(input.projectId) || !PROJECT_DIR_RE.test(input.target.id)) {
    ctx.log?.('Cópia da versão publicada não gravada: nome de projeto/alvo que não serve de pasta.');
    return null;
  }
  const file = join(input.cacheDir, ...publishedCopyRelPath(input.projectId, input.target.id).split('/'));
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, file);
  return file;
}
