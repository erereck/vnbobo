/**
 * Rota da PUBLICAÇÃO COM 1 CLIQUE do servidor local do editor (F7, D2; `docs/F7_DESENHO.md` §2–§5, §18–§19) — o MESMO
 * `@vnbobo/deploy` do `vnbobo deploy`. A conversa está em `src/deploy/protocol.ts`.
 *
 * Duas fases (regra 4 do PLANO_F7): `POST plan` gera o site (o MESMO build do Publicar, com o endereço e o "Esconder dos
 * buscadores" do alvo) e lê o destino REAL na hospedagem → devolve o RESUMO e um `planId` (128 bits, uso único, 5 min,
 * amarrado ao projeto, ao alvo, à impressão da pasta do site e à cabeça remota lida no plano); só o `POST commit` com
 * esse `planId` — vindo do clique em "Publicar agora" — envia. Nada aqui publica sozinho (Salvar, salvamento automático,
 * reabrir a janela, atalho: nenhum chama o `commit`).
 *
 * Guardas (além das do servidor: só o próprio PC, `Host` local):
 *   - todo pedido que não é GET/HEAD exige `isTrustedWrite` — o despachante NEGA POR PADRÃO (403 antes de chegar
 *     aqui) e a rota confere de novo (`ctx.trusted`: cabeçalho do editor, mesma origem);
 *   - o `commit` exige ALÉM disso o `Origin` do próprio editor (o navegador manda sozinho; barreira contra engano de
 *     um programa local, não segurança — modelo de ameaça, §19);
 *   - `commit` sem plano, com `planId` usado ou vencido, com o site mudado (impressão da pasta) ou com a cabeça remota
 *     mudada (o motorista confere antes de enviar) = 409; uma operação por site de cada vez (409);
 *   - o token só chega no `POST accounts`, entra no redator NA HORA, vai para o cofre (DPAPI, `%LOCALAPPDATA%`) e NUNCA
 *     volta: a página só vê metadados (conta, repositório, validade, últimos 4); o corpo do pedido nunca é registrado;
 *   - `publish.json` é dado NÃO confiável (viaja com a pasta): validado a cada leitura; conta fora do cofre DESTE PC =
 *     "configurar de novo" (409 antes de gerar o site); as bases de API são do código (`@vnbobo/deploy`);
 *   - tudo que sai (NDJSON, JSON, `log`) passa pelo redator.
 *
 * Contexto do `@vnbobo/deploy`: o cofre do Windows + o transporte de verdade; com `VITEST`/`VNBOBO_TEST` (testes e
 * roteiros) o `@vnbobo/deploy` RECUSA os dois — aqui o modo de teste usa as hospedagens FALSAS de
 * `VNBOBO_DEPLOY_TEST_HOSTS` (só `http://127.0.0.1`) e o cofre numa pasta temporária (`VNBOBO_DEPLOY_TEST_VAULT`) ou
 * na memória. Sem `VNBOBO_TEST`, essas variáveis são IGNORADAS.
 *
 * Montagem: o despachante do servidor recolhe este arquivo (`ROUTE`, prefixo `deploy` → `/__vnbobo/deploy/…`), no
 * servidor do repositório e no pacote portátil (a mesma lista de rotas). Uma instância só por processo: os planos e o
 * "ocupado" de cada site são um só estado (o build do Publicar e o plano daqui também se esperam — `claimSite`).
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import {
  DEPLOY_CONFIG,
  DeployError,
  HOST_MESSAGE_MAX,
  HOST_OF_KIND,
  PUBLISH_FILE_NAME,
  createCredentialStore,
  createLiveClient,
  createRedactor,
  createTransport,
  deployError,
  driverFor,
  externalText,
  isAccountKey,
  isTestEnvironment,
  memoryStore,
  publishedCopyRelPath,
  serializePublishFile,
  validatePublishFile,
  type CredentialMeta,
  type DeployContext,
  type DeployDriver,
  type DeployEvent,
  type DeployPlan,
  type DeployTarget,
  type HostId,
  type LiveClient,
  type PlanInput,
  type PublishFile,
  type PublishedRecord,
  type TargetKind,
} from '@vnbobo/deploy';
import type { EditorRoute, ProjectRoot, RouteContext } from './project-server.ts';
import {
  claimSite,
  importCli,
  markSite,
  publishLayout,
  refusalOf,
  releaseSite,
  removeTree,
  runSiteBuild,
  siteBusy,
  type PublishLayout,
  type PublishRouteDeps,
} from './publish-route.ts';
import type {
  CommitStreamEvent,
  DeployFailure,
  DeploySettings,
  DeployStatus,
  PlanStreamEvent,
  PlanTimings,
} from '../src/deploy/protocol.ts';
import type { PublishEvent, PublishResult } from '../src/publish/protocol.ts';

const JSON_TYPE = 'application/json; charset=utf-8';
const NDJSON_TYPE = 'application/x-ndjson; charset=utf-8';
const PLAN_ID_RE = /^[0-9a-f]{32}$/;
const HOSTS: readonly HostId[] = ['github', 'cloudflare', 'vercel'];
const DRIVER_OF_HOST: Readonly<Record<HostId, TargetKind>> = {
  github: 'github-pages',
  cloudflare: 'cloudflare-workers',
  vercel: 'vercel',
};
/** Corpo máximo do `POST accounts` (um token + o repositório) e dos outros pedidos. */
const ACCOUNT_BODY_MAX = 8 * 1024;
const SETTINGS_BODY_MAX = 64 * 1024;
const SMALL_BODY_MAX = 2 * 1024;
/** Códigos do motorista que, ANTES de enviar qualquer byte, querem dizer "o resumo não vale mais" → 409. */
const STALE_PLAN_CODES = new Set(['remote.changed', 'site.changed', 'plan.mismatch']);

// ---------------------------------------------------------------------------------------------------------------------
// Contexto do @vnbobo/deploy (real × modo de teste)
// ---------------------------------------------------------------------------------------------------------------------

/** Variável (SÓ com `VNBOBO_TEST`/`VITEST`): hospedagens FALSAS — `{ github: { 'api.github.com': base, … }, live }`. */
export const TEST_HOSTS_ENV = 'VNBOBO_DEPLOY_TEST_HOSTS';
/** Variável (SÓ em teste): pasta TEMPORÁRIA do cofre DPAPI de teste (sem ela, cofre na memória). */
export const TEST_VAULT_ENV = 'VNBOBO_DEPLOY_TEST_VAULT';

/** Hospedagens falsas do modo de teste: bases `http://127.0.0.1:<porta>` por host + o "no ar" por prefixo. */
export interface TestHosts {
  readonly github?: Readonly<Record<string, string>>;
  readonly cloudflare?: Readonly<Record<string, string>>;
  readonly vercel?: Readonly<Record<string, string>>;
  /** Endereço público do site (`https://fulano.github.io/jogo/`) → o site falso (`http://127.0.0.1:<porta>/`). */
  readonly live?: Readonly<Record<string, string>>;
}

const LOOPBACK_RE = /^http:\/\/127\.0\.0\.1:\d{1,5}\/?$/;

/** Lê `VNBOBO_DEPLOY_TEST_HOSTS` (JSON); só bases de `127.0.0.1` passam. */
export function parseTestHosts(text: string | undefined): TestHosts {
  if (!text) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  const out: Record<string, Record<string, string>> = {};
  if (!raw || typeof raw !== 'object') return {};
  for (const key of ['github', 'cloudflare', 'vercel', 'live'] as const) {
    const v = (raw as Record<string, unknown>)[key];
    if (!v || typeof v !== 'object') continue;
    const m: Record<string, string> = {};
    for (const [k, base] of Object.entries(v as Record<string, unknown>))
      if (typeof base === 'string' && LOOPBACK_RE.test(base)) m[k] = base.replace(/\/$/, '');
    out[key] = m;
  }
  return out as TestHosts;
}

/** O cliente "no ar" do modo de teste: o endereço público vira o site falso (o resto passa como está e é recusado). */
export function mappedLive(live: Readonly<Record<string, string>> | undefined): LiveClient {
  const real = createLiveClient();
  return {
    get: (url, opts) => {
      for (const [prefix, base] of Object.entries(live ?? {}))
        if (url.startsWith(prefix)) return real.get(`${base}/${url.slice(prefix.length)}`, opts);
      return real.get(url, opts);
    },
  };
}

/**
 * O `DeployContext` deste servidor: de verdade (cofre do Windows, transporte com os hosts fixos) ou, com
 * `VNBOBO_TEST`/`VITEST`, as hospedagens FALSAS das variáveis — o `@vnbobo/deploy` recusa o cofre e o transporte reais
 * em teste de qualquer jeito.
 */
export function deployContextFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): DeployContext {
  const redactor = createRedactor();
  if (!isTestEnvironment(env) && !isTestEnvironment(process.env))
    return {
      redactor,
      credentials: createCredentialStore({ redactor }),
      transport: (h) => createTransport(h, { redactor }),
      live: createLiveClient(),
    };
  const hosts = parseTestHosts(env[TEST_HOSTS_ENV] ?? env['NOVELO_DEPLOY_TEST_HOSTS']);
  const vault = env[TEST_VAULT_ENV] ?? env['NOVELO_DEPLOY_TEST_VAULT'];
  return {
    redactor,
    credentials: vault ? createCredentialStore({ redactor, dir: vault, env }) : memoryStore(redactor),
    transport: (h) => {
      const base = hosts[h];
      if (!base || !Object.keys(base).length)
        throw deployError(
          redactor,
          'test.noHost',
          'Modo de teste sem a hospedagem falsa desta publicação (nada foi enviado).',
          'Rode o roteiro com as hospedagens falsas do @vnbobo/deploy/testing.',
        );
      return createTransport(h, { redactor, loopbackBase: base });
    },
    live: mappedLive(hosts.live),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// publish.json (dado NÃO confiável)
// ---------------------------------------------------------------------------------------------------------------------

export interface ReadSettings {
  readonly file: PublishFile | null;
  readonly invalid: boolean;
  readonly problems: string[];
}

/** Lê e valida o `publish.json` da pasta do projeto. As mensagens não ecoam valor do arquivo. */
export function readPublishFile(projectDir: string): ReadSettings {
  const path = join(projectDir, PUBLISH_FILE_NAME);
  if (!existsSync(path)) return { file: null, invalid: false, problems: [] };
  let json: unknown;
  try {
    if (statSync(path).size > SETTINGS_BODY_MAX)
      return { file: null, invalid: true, problems: ['O arquivo de configurações de publicação é grande demais.'] };
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { file: null, invalid: true, problems: ['O arquivo de configurações de publicação está ilegível.'] };
  }
  const v = validatePublishFile(json);
  if (!v.ok) return { file: null, invalid: true, problems: v.errors.slice(0, 5).map((e) => e.message) };
  return { file: v.value, invalid: false, problems: v.warnings.slice(0, 5).map((w) => w.message) };
}

/** Grava o `publish.json` (canônico, atômico). */
export function writePublishFile(projectDir: string, file: PublishFile): void {
  const path = join(projectDir, PUBLISH_FILE_NAME);
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(tmp, serializePublishFile(file));
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** O registro da publicação (`last`) do alvo — relido e validado AGORA. `null` = gravado. */
export function savePublishedRecord(projectDir: string, targetId: string, last: PublishedRecord): string | null {
  const cur = readPublishFile(projectDir);
  if (!cur.file)
    return 'as configurações de publicação mudaram e ficaram inválidas: o registro desta publicação não foi guardado';
  if (!cur.file.targets.some((t) => t.id === targetId))
    return 'o destino saiu das configurações durante a publicação: o registro não foi guardado';
  try {
    writePublishFile(projectDir, {
      ...cur.file,
      targets: cur.file.targets.map((t) => (t.id === targetId ? { ...t, last } : t)),
    });
    return null;
  } catch {
    return 'o registro desta publicação não pôde ser gravado nas configurações (o envio deu certo)';
  }
}

/**
 * Domínio próprio do GitHub Pages: o arquivo `CNAME` na raiz do site (no modo "a partir de branch" ele é o que vale;
 * o `cname` do Pages é ajustado pelo `@vnbobo/deploy`). `cname: null` explícito = sem domínio → o arquivo sai; campo
 * ausente (configuração de antes) = o `CNAME` que a pessoa pôs à mão fica.
 */
export function syncCname(siteDir: string, target: DeployTarget): void {
  if (target.kind !== 'github-pages' || target.cname === undefined) return;
  const file = join(siteDir, 'CNAME');
  if (target.cname) {
    const want = `${target.cname}\n`;
    if (!existsSync(file) || readFileSync(file, 'utf8') !== want) writeFileSync(file, want);
  } else rmSync(file, { force: true });
}

/** O que diz ONDE um alvo publica (o resto — `siteUrl` lembrado, página do itch — não muda o lugar). */
const PLACE_KEYS = ['account', 'owner', 'repo', 'branch', 'mode', 'cname', 'script', 'project'] as const;

/**
 * Os dois alvos publicam no MESMO lugar (mesmo tipo, conta, repositório/branch/domínio, script ou projeto)? É a regra
 * do `withTarget` da página: o registro do que foi ao ar (`last`) só continua valendo nesse caso.
 */
export function samePlace(a: DeployTarget, b: DeployTarget): boolean {
  if (a.kind !== b.kind) return false;
  const field = (t: DeployTarget, k: (typeof PLACE_KEYS)[number]): unknown =>
    (t as unknown as Record<string, unknown>)[k] ?? null;
  return PLACE_KEYS.every((k) => field(a, k) === field(b, k));
}

/** A conta do alvo está no cofre DESTE PC? (GitHub: sem diferenciar maiúsculas, como o GitHub.) */
export function accountOf(target: DeployTarget, accounts: readonly CredentialMeta[]): CredentialMeta | null {
  if (!('account' in target)) return null;
  const want = target.account.toLowerCase();
  return accounts.find((a) => a.account.toLowerCase() === want) ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Impressão da pasta do site (o "Publicar agora" só vale para o site do resumo)
// ---------------------------------------------------------------------------------------------------------------------

/** sha256 de (caminho, tamanho, data de modificação) de cada arquivo do site, em ordem. Barato (só `stat`). */
export function siteFingerprint(dir: string): string {
  const rows: string[] = [];
  const walk = (abs: string, rel: string): void => {
    let entries;
    try {
      entries = readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const p = join(abs, e.name);
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) {
        const st = statSync(p);
        rows.push(`${r}\t${st.size}\t${st.mtimeMs}`);
      }
    }
  };
  walk(dir, '');
  rows.sort();
  return createHash('sha256').update(rows.join('\n')).digest('hex');
}

// ---------------------------------------------------------------------------------------------------------------------
// A rota
// ---------------------------------------------------------------------------------------------------------------------

export interface DeployRouteDeps {
  /** O contexto do `@vnbobo/deploy` (testes: `testDeployContext` com as hospedagens falsas). Padrão: do ambiente. */
  readonly context?: () => DeployContext;
  /** O `@vnbobo/cli` (testes trocam o `buildSite`). */
  readonly loadCli?: PublishRouteDeps['loadCli'];
  /** Pasta de cache (como a do Publicar). */
  readonly cacheDir?: string;
  /** Player fixo para o build (roteiros — `PublishRouteDeps.playerDist`). */
  readonly playerDist?: string;
  readonly removeDir?: (dir: string) => Promise<void>;
  /** Relógio (ms) — vencimento do `planId`. */
  readonly now?: () => number;
  /** Validade do `planId` (padrão 5 min). */
  readonly planTtlMs?: number;
  /**
   * Quanto o `commit` segura a resposta esperando o 1º evento que não é passo/linha (a conferência da cabeça remota
   * vem antes de qualquer envio): resumo velho → 409 em vez de um NDJSON começado. Padrão 3 s.
   */
  readonly commitHoldMs?: number;
}

interface PlanRecord {
  readonly id: string;
  /** `<raiz>/<id>` do projeto. */
  readonly project: string;
  readonly targetId: string;
  readonly plan: DeployPlan;
  readonly input: PlanInput;
  readonly outDir: string;
  readonly projectDir: string;
  readonly fingerprint: string;
  readonly expiresAt: number;
  used: boolean;
}

/** Corpo JSON pequeno (ou `null` se não for JSON). Nunca registrado. */
async function bodyJson(ctx: RouteContext, limit: number): Promise<Record<string, unknown> | null> {
  try {
    const v = JSON.parse(new TextDecoder().decode(await ctx.body(limit))) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** `Origin` presente e do PRÓPRIO editor (mesmo `Host`). */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== 'string' || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function createDeployRoute(deps: DeployRouteDeps = {}): EditorRoute {
  let context: DeployContext | null = null;
  /** O contexto do `@vnbobo/deploy`, criado no 1º uso (o cofre não é tocado até alguém publicar). */
  const ctxOf = (): DeployContext => (context ??= (deps.context ?? (() => deployContextFromEnv()))());
  const loadCli = deps.loadCli ?? importCli;
  const removeDir = deps.removeDir ?? removeTree;
  const now = deps.now ?? (() => Date.now());
  const ttl = deps.planTtlMs ?? DEPLOY_CONFIG.planTtlMs;
  const plans = new Map<string, PlanRecord>();
  /** O último envio de cada projeto (`<raiz>/<id>`) por este servidor — `GET status`. */
  const lastSent = new Map<string, NonNullable<DeployStatus['last']>>();

  const purge = (): void => {
    const t = now();
    for (const [id, p] of plans) if (p.expiresAt + 60_000 < t) plans.delete(id);
  };

  const failureOf = (e: unknown): DeployFailure => {
    const r = ctxOf().redactor;
    if (e instanceof DeployError) return { code: e.code, message: r.redact(e.message), whatToDo: r.redact(e.whatToDo) };
    return {
      code: 'internal',
      message: `Erro inesperado: ${externalText(r, e instanceof Error ? e.message : String(e), HOST_MESSAGE_MAX)}`,
      whatToDo: 'Tente de novo; se continuar, avise quem cuida do VNbobo.',
    };
  };

  /** Resposta JSON REDIGIDA. */
  const sendJson = (ctx: RouteContext, status: number, body: unknown): void =>
    ctx.send(status, ctxOf().redactor.redact(JSON.stringify(body)), JSON_TYPE);
  const sendFailure = (ctx: RouteContext, status: number, f: DeployFailure): void => sendJson(ctx, status, f);
  const log = (ctx: RouteContext, m: string): void => ctx.log(ctxOf().redactor.redact(m));

  async function accountsList(): Promise<CredentialMeta[]> {
    return [...(await ctxOf().credentials.list())];
  }

  // --- contas (do PC, não do projeto) ------------------------------------------------------------------------------

  async function accounts(req: IncomingMessage, ctx: RouteContext, rest: string[]): Promise<void> {
    const method = req.method ?? 'GET';
    if ((method === 'GET' || method === 'HEAD') && rest.length === 0) {
      try {
        return sendJson(ctx, 200, await accountsList());
      } catch (e) {
        return sendFailure(ctx, 500, failureOf(e));
      }
    }
    if (method !== 'POST' && method !== 'DELETE') return ctx.send(405, 'operação não suportada');
    if (!ctx.trusted) return ctx.send(403, 'só o editor aberto neste computador pode mexer nas contas de publicação');
    if (method === 'DELETE') {
      const account = rest.join('/');
      if (rest.length < 1 || !isAccountKey(account)) return ctx.send(400, 'conta inválida');
      try {
        const gone = await ctxOf().credentials.forget(account);
        return sendJson(ctx, 200, { forgotten: gone });
      } catch (e) {
        return sendFailure(ctx, 500, failureOf(e));
      }
    }
    if (rest.length) return ctx.send(404, 'rota desconhecida');
    const body = await bodyJson(ctx, ACCOUNT_BODY_MAX);
    // o token entra no redator ANTES de qualquer outra coisa (inclusive de uma recusa)
    const token = typeof body?.['token'] === 'string' ? body['token'].trim() : '';
    if (token) ctxOf().redactor.add(token);
    const host = body?.['host'];
    if (!body || typeof host !== 'string' || !(HOSTS as readonly string[]).includes(host))
      return sendFailure(ctx, 400, {
        code: 'connect.invalid',
        message: 'Pedido de conexão inválido.',
        whatToDo: 'Abra Contas de publicação e tente de novo.',
      });
    const str = (k: string): string | undefined =>
      typeof body[k] === 'string' && (body[k] as string).trim() ? (body[k] as string).trim() : undefined;
    const driver = driverFor(DRIVER_OF_HOST[host as HostId]) as DeployDriver;
    if (!driver.connect) return ctx.send(400, 'hospedagem sem conexão');
    try {
      const owner = str('owner');
      const repo = str('repo');
      const accountId = str('accountId');
      const meta = await driver.connect(
        { token, ...(owner ? { owner } : {}), ...(repo ? { repo } : {}), ...(accountId ? { accountId } : {}) },
        ctxOf(),
      );
      log(ctx, `publicar: conta conectada (${meta.account})`);
      return sendJson(ctx, 200, meta);
    } catch (e) {
      const f = failureOf(e);
      log(ctx, `publicar: conectar ${host}: ${f.code}`);
      return sendFailure(ctx, e instanceof DeployError ? 422 : 500, f);
    }
  }

  // --- configurações do projeto --------------------------------------------------------------------------------------

  async function settings(layout: PublishLayout): Promise<DeploySettings> {
    const cur = readPublishFile(layout.projectDir);
    let list: CredentialMeta[] = [];
    try {
      list = await accountsList();
    } catch {
      // cofre indisponível: nenhuma conta (a janela pede para conectar)
    }
    return {
      file: cur.file,
      invalid: cur.invalid,
      problems: cur.problems,
      accounts: list,
      vault: ctxOf().credentials.kind,
      readOnly: layout.root === 'fixture',
    };
  }

  async function saveSettings(ctx: RouteContext, layout: PublishLayout): Promise<void> {
    if (layout.root === 'fixture')
      return sendFailure(ctx, 409, {
        code: 'settings.readOnly',
        message: 'Este projeto é um exemplo somente leitura: o destino não fica guardado nele.',
        whatToDo: 'Use Arquivo › Salvar como… para ter uma cópia sua.',
      });
    const body = await bodyJson(ctx, SETTINGS_BODY_MAX);
    const v = validatePublishFile(body?.['file']);
    if (!v.ok)
      return sendFailure(ctx, 422, {
        code: 'settings.invalid',
        message: `Configurações de publicação inválidas: ${v.errors
          .slice(0, 3)
          .map((e) => e.message)
          .join('; ')}`,
        whatToDo: 'Confira os campos do destino.',
      });
    // o `last` (registro do que foi ao ar) vem do DISCO, nunca da página — e só fica quando o alvo continua no MESMO
    // lugar (outra conta, repositório, branch, domínio, script ou projeto com o mesmo id = nunca foi publicado ali)
    const disk = readPublishFile(layout.projectDir).file;
    const file: PublishFile = {
      ...v.value,
      targets: v.value.targets.map((t) => {
        const { last: _ignored, ...rest } = t;
        const before = disk?.targets.find((d) => d.id === t.id);
        const last = before?.last && samePlace(before, t) ? before.last : undefined;
        return (last ? { ...rest, last } : rest) as DeployTarget;
      }),
    };
    try {
      writePublishFile(layout.projectDir, file);
    } catch (e) {
      return sendFailure(ctx, 500, {
        code: 'settings.write',
        message: `As configurações de publicação não foram gravadas (${(e as Error).message}).`,
        whatToDo: 'Confira se a pasta do projeto pode ser gravada.',
      });
    }
    return sendJson(ctx, 200, await settings(layout));
  }

  // --- plano ---------------------------------------------------------------------------------------------------------

  async function planRoute(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: RouteContext,
    layout: PublishLayout,
  ): Promise<void> {
    purge();
    const body = await bodyJson(ctx, SMALL_BODY_MAX);
    const targetId = typeof body?.['target'] === 'string' ? body['target'] : '';
    const cur = readPublishFile(layout.projectDir);
    const target = cur.file?.targets.find((t) => t.id === targetId);
    if (!cur.file || !target)
      return sendFailure(ctx, 409, {
        code: 'target.missing',
        message: cur.invalid
          ? 'As configurações de publicação deste projeto estão com problema.'
          : 'Este destino não está configurado neste projeto.',
        whatToDo: 'Escolha o destino de novo no Publicar.',
      });
    const host = HOST_OF_KIND[target.kind];
    if (host) {
      let list: CredentialMeta[];
      try {
        list = await accountsList();
      } catch (e) {
        return sendFailure(ctx, 500, failureOf(e));
      }
      if (!accountOf(target, list))
        return sendFailure(ctx, 409, {
          code: 'account.missing',
          message: 'A conta deste destino não está conectada neste computador (nada foi gerado nem enviado).',
          whatToDo: 'Conecte a conta em Contas de publicação (as configurações podem ter vindo de outro computador).',
        });
    }
    if (!claimSite(layout.outDir, 'build')) return ctx.send(409, 'este jogo já está sendo publicado');
    res.statusCode = 200;
    res.setHeader('Content-Type', NDJSON_TYPE);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const redactor = ctxOf().redactor;
    const emit = (e: PlanStreamEvent): void => {
      if (!res.writableEnded) res.write(`${redactor.redact(JSON.stringify(e))}\n`);
    };
    const project = `${layout.root}/${layout.id}`;
    /** O que falhou: o build (recusa com os motivos) ou a conferência do destino (erro da hospedagem). */
    let phase: 'build' | 'plan' = 'build';
    /** Tempo de cada etapa (medida: vai no `planned` e no log). */
    const ms = { build: 0, plan: 0, fingerprint: 0 };
    const t0 = performance.now();
    const timed = async <T>(k: keyof typeof ms, f: () => Promise<T> | T): Promise<T> => {
      const s = performance.now();
      try {
        return await f();
      } finally {
        ms[k] += performance.now() - s;
      }
    };
    try {
      let t: DeployTarget = target;
      let built = await timed('build', () =>
        runSiteBuild({
          layout,
          ctx,
          emit: emit as (e: PublishEvent) => void,
          loadCli,
          removeDir,
          publishTarget: t.id,
          ...(deps.playerDist ? { playerDist: deps.playerDist } : {}),
        }),
      );
      markSite(layout.outDir, 'plan');
      phase = 'plan';
      syncCname(layout.outDir, t);
      emit({ t: 'plan', label: 'Conferindo o destino' });
      let { input, plan } = await timed('plan', () => makePlan(t, built.build, layout));
      // o endereço só a hospedagem sabe (Cloudflare/Vercel na 1ª vez): guarda e gera de novo, para a prévia do link
      // (WhatsApp) sair com imagem já nesta publicação
      if (!t.siteUrl && plan.summary.siteUrl && host && layout.root === 'local') {
        const remembered = rememberSiteUrl(layout.projectDir, t.id, plan.summary.siteUrl);
        if (remembered) {
          t = remembered;
          emit({ t: 'log', text: `Endereço do site: ${plan.summary.siteUrl} — gerando o site de novo com ele.` });
          markSite(layout.outDir, 'build');
          phase = 'build';
          built = await timed('build', () =>
            runSiteBuild({
              layout,
              ctx,
              emit: emit as (e: PublishEvent) => void,
              loadCli,
              removeDir,
              publishTarget: t.id,
              ...(deps.playerDist ? { playerDist: deps.playerDist } : {}),
            }),
          );
          markSite(layout.outDir, 'plan');
          phase = 'plan';
          syncCname(layout.outDir, t);
          emit({ t: 'plan', label: 'Conferindo o destino' });
          ({ input, plan } = await timed('plan', () => makePlan(t, built.build, layout)));
        }
      }
      const fingerprint = await timed('fingerprint', () => siteFingerprint(layout.outDir));
      const id = randomBytes(DEPLOY_CONFIG.planIdBits / 8).toString('hex');
      const expiresAt = now() + ttl;
      plans.set(id, {
        id,
        project,
        targetId: t.id,
        plan,
        input,
        outDir: layout.outDir,
        projectDir: layout.projectDir,
        fingerprint,
        expiresAt,
        used: false,
      });
      const timings: PlanTimings = {
        build: Math.round(ms.build),
        plan: Math.round(ms.plan),
        fingerprint: Math.round(ms.fingerprint),
        total: Math.round(performance.now() - t0),
      };
      log(
        ctx,
        `publicar ${project}: resumo em ${timings.total} ms (site ${timings.build}, destino ${timings.plan}, impressão da pasta ${timings.fingerprint})`,
      );
      // à página vai SÓ o resumo (o plano inteiro — listas, dados do motorista — fica aqui)
      emit({
        t: 'planned',
        planId: id,
        expiresAt: new Date(expiresAt).toISOString(),
        targetId: t.id,
        summary: plan.summary,
        result: built.result satisfies PublishResult,
        timings,
      });
    } catch (e) {
      log(
        ctx,
        `publicar ${project} (${phase === 'build' ? 'site' : 'plano'}): ${e instanceof Error ? e.message : String(e)}`,
      );
      if (phase === 'plan' || e instanceof DeployError) emit({ t: 'failed', ...failureOf(e) });
      else emit({ t: 'refused', refusal: refusalOf(e) });
    } finally {
      releaseSite(layout.outDir);
      res.end();
    }
  }

  async function makePlan(
    target: DeployTarget,
    build: {
      readonly outDir: string;
      readonly hideFromSearch: boolean;
      readonly cacheDir: string;
      readonly manifest: { readonly projectId: string };
    },
    layout: PublishLayout,
  ): Promise<{ input: PlanInput; plan: DeployPlan }> {
    const projectId = build.manifest.projectId;
    const copy = join(build.cacheDir, ...publishedCopyRelPath(projectId, target.id).split('/'));
    let published: Uint8Array | undefined;
    try {
      published = existsSync(copy) ? new Uint8Array(readFileSync(copy)) : undefined;
    } catch {
      published = undefined;
    }
    const input: PlanInput = {
      target,
      projectId,
      siteDir: build.outDir,
      hideFromSearch: build.hideFromSearch,
      cacheDir: build.cacheDir,
      ...(target.kind === 'zip' ? { outFile: layout.zipPath } : {}),
      ...(published ? { publishedBuildJson: published } : {}),
    };
    const plan = await (driverFor(target.kind) as DeployDriver).plan(input, ctxOf());
    return { input, plan };
  }

  /** Grava o endereço que a hospedagem informou no alvo (só se o alvo continua igual). */
  function rememberSiteUrl(projectDir: string, targetId: string, siteUrl: string): DeployTarget | null {
    const cur = readPublishFile(projectDir).file;
    const t = cur?.targets.find((x) => x.id === targetId);
    if (!cur || !t || t.siteUrl) return null;
    const next = { ...t, siteUrl } as DeployTarget;
    const v = validatePublishFile(
      JSON.parse(serializePublishFile({ ...cur, targets: cur.targets.map((x) => (x.id === targetId ? next : x)) })),
    );
    if (!v.ok) return null;
    try {
      writePublishFile(projectDir, v.value);
    } catch {
      return null;
    }
    return v.value.targets.find((x) => x.id === targetId) ?? null;
  }

  // --- envio ---------------------------------------------------------------------------------------------------------

  async function commitRoute(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: RouteContext,
    layout: PublishLayout,
  ): Promise<void> {
    purge();
    // barreira contra ENGANO (não contra programa da conta): o clique em "Publicar agora" vem do editor no navegador
    if (!sameOrigin(req)) return ctx.send(403, 'confirme a publicação pela janela do Publicar do editor');
    const body = await bodyJson(ctx, SMALL_BODY_MAX);
    const planId = typeof body?.['planId'] === 'string' ? body['planId'] : '';
    const stale = (code: string, message: string): void =>
      sendFailure(ctx, 409, { code, message, whatToDo: 'Clique em Publicar de novo para ver o resumo atualizado.' });
    const rec = PLAN_ID_RE.test(planId) ? plans.get(planId) : undefined;
    if (!rec) return stale('plan.missing', 'Este resumo não existe mais (nada foi enviado).');
    if (rec.project !== `${layout.root}/${layout.id}`) return stale('plan.mismatch', 'Este resumo é de outro projeto.');
    if (rec.used) return stale('plan.used', 'Este resumo já foi usado (nada foi enviado de novo).');
    if (rec.expiresAt <= now()) return stale('plan.expired', 'O resumo venceu (vale 5 minutos; nada foi enviado).');
    const foreign = rec.plan.summary.foreign;
    if (foreign.needsTypedConfirm) {
      const typed = typeof body?.['confirmName'] === 'string' ? body['confirmName'].trim() : '';
      if (!foreign.confirmName || typed !== foreign.confirmName)
        return sendFailure(ctx, 409, {
          code: 'confirm.name',
          message: 'O destino já tem conteúdo que não é de um jogo do VNbobo: digite o nome para confirmar.',
          whatToDo: `Digite exatamente "${foreign.confirmName ?? ''}" e clique em Publicar agora.`,
        });
    }
    if (siteBusy(layout.outDir)) return ctx.send(409, 'este jogo já está sendo publicado');
    if (siteFingerprint(rec.outDir) !== rec.fingerprint)
      return stale('site.changed', 'O site foi gerado de novo depois do resumo (nada foi enviado).');
    if (!claimSite(layout.outDir, 'commit')) return ctx.send(409, 'este jogo já está sendo publicado');
    rec.used = true;
    const redactor = ctxOf().redactor;
    // o cabeçalho espera o 1º evento de verdade: um resumo velho (cabeça remota mudou) vira 409, não um NDJSON
    let open = false;
    const held: string[] = [];
    const startStream = (): void => {
      if (open || res.writableEnded) return;
      open = true;
      res.statusCode = 200;
      res.setHeader('Content-Type', NDJSON_TYPE);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      for (const l of held) res.write(l);
      held.length = 0;
    };
    const write = (e: CommitStreamEvent): void => {
      const line = `${redactor.redact(JSON.stringify(e))}\n`;
      if (open) {
        if (!res.writableEnded) res.write(line);
      } else held.push(line);
    };
    const hold = setTimeout(startStream, deps.commitHoldMs ?? 3000);
    let early: DeployFailure | null = null;
    const onEvent = (e: DeployEvent): void => {
      if (!open && e.type === 'failed' && STALE_PLAN_CODES.has(e.code)) {
        early = { code: e.code, message: e.message, whatToDo: e.whatToDo };
        return;
      }
      if (!open && e.type !== 'step' && e.type !== 'log') startStream();
      write(e);
    };
    const project = `${layout.root}/${layout.id}`;
    try {
      const driver = driverFor(rec.plan.kind) as DeployDriver;
      const result = await driver.commit(rec.plan, rec.input, ctxOf(), onEvent);
      startStream();
      const note = layout.root === 'local' ? savePublishedRecord(rec.projectDir, rec.targetId, result.last) : null;
      write({
        type: 'recorded',
        targetId: rec.targetId,
        last: result.last,
        siteUrl: result.siteUrl,
        live: result.live,
        ...(result.output ? { output: result.output } : {}),
        ...(note ? { note } : {}),
      });
      lastSent.set(project, {
        targetId: rec.targetId,
        at: new Date(now()).toISOString(),
        ok: true,
        siteUrl: result.siteUrl,
        live: result.live,
      });
      log(ctx, `publicar ${project}: enviado (${rec.targetId}${result.live ? ', no ar' : ''})`);
    } catch (e) {
      const f = failureOf(e);
      lastSent.set(project, {
        targetId: rec.targetId,
        at: new Date(now()).toISOString(),
        ok: false,
        siteUrl: null,
        live: false,
        code: f.code,
      });
      log(ctx, `publicar ${project} (envio): ${f.code}`);
      if (!open && (early || (e instanceof DeployError && STALE_PLAN_CODES.has(e.code)))) {
        clearTimeout(hold);
        held.length = 0;
        releaseSite(layout.outDir);
        return sendFailure(ctx, 409, early ?? f);
      }
      startStream();
      // o motorista já mandou o `failed`; um erro de FORA dele (raro) também vira um
      if (!(e instanceof DeployError)) write({ type: 'failed', ...f });
    } finally {
      clearTimeout(hold);
      releaseSite(layout.outDir);
      if (!res.writableEnded && open) res.end();
    }
  }

  // --- despacho ------------------------------------------------------------------------------------------------------

  async function handle(req: IncomingMessage, res: ServerResponse, ctx: RouteContext): Promise<void> {
    const method = req.method ?? 'GET';
    const reading = method === 'GET' || method === 'HEAD';
    if (ctx.parts[0] === 'accounts') return accounts(req, ctx, ctx.parts.slice(1));
    const [rootPart, idPart, action, ...extra] = ctx.parts;
    if ((rootPart !== 'local' && rootPart !== 'fixture') || !idPart || !action || extra.length)
      return ctx.send(404, 'rota desconhecida');
    if (!ctx.projectDir(rootPart, idPart)) return ctx.send(404, 'projeto não encontrado');
    if (!reading) {
      if (method !== 'POST') return ctx.send(405, 'operação não suportada');
      if (!ctx.trusted) return ctx.send(403, 'só o editor aberto neste computador pode publicar');
    }
    const layout = publishLayout(ctx, rootPart as ProjectRoot, idPart, deps.cacheDir);
    if (action === 'settings' && reading) return sendJson(ctx, 200, await settings(layout));
    if (action === 'status' && reading) {
      const last = lastSent.get(`${layout.root}/${layout.id}`);
      const s: DeployStatus = { busy: siteBusy(layout.outDir), ...(last ? { last } : {}) };
      return sendJson(ctx, 200, s);
    }
    if (reading) return ctx.send(405, 'use POST');
    if (action === 'settings') return saveSettings(ctx, layout);
    if (action === 'plan') return planRoute(req, res, ctx, layout);
    if (action === 'commit') return commitRoute(req, res, ctx, layout);
    return ctx.send(404, 'ação desconhecida');
  }

  return {
    prefix: 'deploy',
    handle: async (req, res, ctx) => {
      try {
        await handle(req, res, ctx);
      } catch (e) {
        // o `catch` genérico do servidor registra a mensagem crua: aqui ela sai REDIGIDA antes
        log(ctx, `publicar: erro em ${req.url ?? ''}: ${e instanceof Error ? e.message : String(e)}`);
        if (!res.headersSent) ctx.send(500, 'erro interno');
        else if (!res.writableEnded) res.end();
      }
    },
  };
}

/** A rota do servidor (o contexto do `@vnbobo/deploy` vem do ambiente, no 1º uso). */
export const ROUTE: EditorRoute = createDeployRoute();
