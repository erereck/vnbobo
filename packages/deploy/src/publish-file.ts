/**
 * `publish.json` (F7_DESENHO §2): validação própria (fora do `@vnbobo/format`, como o `editor.json`) e serialização
 * canônica (chaves em ordem fixa). PURO (`tsconfig.src.json`).
 *
 * O arquivo é dado NÃO confiável (viaja com a pasta do projeto): tudo é conferido por regex fixa, `siteUrl` só
 * `https://…/` sem usuário/senha/consulta, nenhum texto com cara de token — em valor OU em chave (recusado: o
 * `publish.json` nunca leva segredo), campo desconhecido = aviso (arquivo de um editor mais novo) e nunca usado; alvo
 * de tipo desconhecido = aviso e fica de fora. As mensagens NUNCA ecoam valor do arquivo (só o campo e o motivo); um
 * nome de campo/tipo só aparece se for curto e com cara de identificador (`ECHO_SAFE_RE` — uma credencial não cabe).
 * Padrões: `hideFromSearch` true, `branch` "main", `mode` "branch", `history` "current-only".
 *
 * S0: assinaturas, `isAccountKey`, `hostOfAccount`. D1 (17/10/2026): `validatePublishFile`, `serializePublishFile`.
 */
import type { Issue, ValidationResult } from '@vnbobo/format';
import { ACCOUNT_RE, PUBLISH_FILE_VERSION } from './config.ts';
import type {
  AccountKey,
  CloudflareWorkersTarget,
  DeployTarget,
  GitHubPagesTarget,
  HostId,
  ItchZipTarget,
  PublishedRecord,
  PublishFile,
  TargetKind,
  VercelTarget,
  ZipTarget,
} from './types.ts';
import { TARGET_KINDS } from './types.ts';

/** A chave do cofre passa na regex FIXA do desenho? (Nunca vira caminho de arquivo — o cofre usa o hash.) */
export function isAccountKey(value: string): value is AccountKey {
  return ACCOUNT_RE.test(value);
}

/** Hospedagem de uma chave já validada. */
export function hostOfAccount(account: AccountKey): HostId {
  return account.slice(0, account.indexOf(':')) as HostId;
}

/** Hospedagem de cada tipo de alvo com rede. */
export const HOST_OF_KIND: Readonly<Partial<Record<TargetKind, HostId>>> = {
  'github-pages': 'github',
  'cloudflare-workers': 'cloudflare',
  vercel: 'vercel',
};

/** Id de alvo: curto, minúsculo (`gh`, `cf`, `itch`…) — vira nome da cópia publicada no cache. */
export const TARGET_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
/** Login/organização do GitHub. */
export const GITHUB_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
/** Repositório do GitHub (sem `.`/`..` e sem terminar em `.git`). */
export const GITHUB_REPO_RE = /^(?!\.{1,2}$)(?!.*\.git$)[A-Za-z0-9._-]{1,100}$/;
/** Branch: nome simples de ref do git (sem `..`, `//`, `@{`, `.lock`, espaço, controle). */
export const GIT_BRANCH_RE =
  /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)(?!.*\.lock$)(?!.*\/$)(?!.*\.$)[A-Za-z0-9._/-]{1,100}$/;
/** Script do Cloudflare Workers. */
export const CLOUDFLARE_SCRIPT_RE = /^[a-z0-9](?:[a-z0-9_-]{0,61}[a-z0-9])?$/;
/** Projeto da Vercel. */
export const VERCEL_PROJECT_RE = /^(?!.*---)[a-z0-9][a-z0-9._-]{0,99}$/;
/** Domínio próprio (`jogos.exemplo.com`). */
export const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Formatos de token que NUNCA podem aparecer no `publish.json` (valor OU chave). */
const SECRET_SHAPES: readonly RegExp[] = [
  /github_pat_[A-Za-z0-9_]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./,
  /x-access-token:/i,
  /\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]{12,}/,
];

/**
 * Texto do arquivo que PODE aparecer numa mensagem (nome de campo ou tipo de alvo desconhecido): curto e com cara de
 * identificador. Uma credencial tem ≥ 20 caracteres (`DEPLOY_CONFIG.credentialMinLength`) e não cabe aqui — nenhuma
 * mensagem da validação ecoa VALOR do arquivo (correção do verificador, 18/10/2026).
 */
const ECHO_SAFE_RE = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/;

/** Nome de campo no caminho do aviso/erro: o nome, se for seguro ecoar; senão um marcador. */
const keySegment = (key: string): string => (ECHO_SAFE_RE.test(key) ? `.${key}` : '.(campo sem nome legível)');

/** Autoridade de um endereço: domínio (ou `localhost`/IPv4) com porta opcional — sem usuário, senha nem IPv6. */
const AUTHORITY_RE =
  /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*(?::\d{1,5})?$/;
/** Caminho de URL sem espaço, barra invertida, `?`, `#` nem caractere de controle. */
const URL_PATH_RE = /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/;

/** `https://…/`, sem usuário/senha, consulta nem fragmento. `null` = ok; senão o motivo. PURO (sem `URL`). */
export function siteUrlProblem(value: string): string | null {
  if (!value.startsWith('https://')) return 'precisa começar com https://';
  if (value.includes('?') || value.includes('#')) return 'não pode ter ? nem #';
  const rest = value.slice('https://'.length);
  const slash = rest.indexOf('/');
  const authority = slash < 0 ? rest : rest.slice(0, slash);
  const path = slash < 0 ? '' : rest.slice(slash);
  if (authority.includes('@')) return 'não pode ter usuário ou senha';
  if (!AUTHORITY_RE.test(authority)) return 'não é um endereço válido';
  if (!path.endsWith('/')) return 'precisa terminar com /';
  if (!URL_PATH_RE.test(path) || path.includes('//') || /(^|\/)\.\.?(\/|$)/.test(path))
    return 'não é um endereço válido';
  return null;
}

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

class Checker {
  readonly errors: Issue[] = [];
  readonly warnings: Issue[] = [];
  err(path: string, message: string): void {
    this.errors.push({ path, message, severity: 'error' });
  }
  warn(path: string, message: string): void {
    this.warnings.push({ path, message, severity: 'warning' });
  }
  unknownKeys(obj: Json, known: readonly string[], path: string): void {
    for (const k of Object.keys(obj))
      if (!known.includes(k))
        this.warn(`${path}${keySegment(k)}`, 'campo desconhecido (de um editor mais novo?) — ignorado');
  }
  str(obj: Json, key: string, path: string, re: RegExp, desc: string, required: boolean): string | undefined {
    const v = obj[key];
    if (v === undefined || v === null) {
      if (required) this.err(`${path}.${key}`, `${desc}: campo obrigatório ausente`);
      return undefined;
    }
    if (typeof v !== 'string') {
      this.err(`${path}.${key}`, `${desc}: esperado texto`);
      return undefined;
    }
    if (!re.test(v)) {
      // o valor recusado NÃO entra na mensagem (pode ser uma credencial colada no lugar errado)
      this.err(`${path}.${key}`, `${desc} inválido (fora do formato aceito)`);
      return undefined;
    }
    return v;
  }
  oneOf<T extends string>(obj: Json, key: string, path: string, values: readonly T[], fallback: T): T {
    const v = obj[key];
    if (v === undefined) return fallback;
    if (typeof v === 'string' && (values as readonly string[]).includes(v)) return v as T;
    this.err(`${path}.${key}`, `esperado ${values.map((x) => JSON.stringify(x)).join(' | ')}`);
    return fallback;
  }
}

const looksLikeSecret = (text: string): boolean => SECRET_SHAPES.some((re) => re.test(text));

/**
 * Procura texto com cara de token em QUALQUER lugar do JSON — valores E chaves (o `publish.json` nunca leva segredo).
 * O caminho devolvido nunca traz a chave suspeita (`keySegment`).
 */
function findSecrets(value: unknown, path: string, out: string[]): void {
  if (typeof value === 'string') {
    if (looksLikeSecret(value)) out.push(path);
  } else if (Array.isArray(value)) value.forEach((v, i) => findSecrets(v, `${path}[${i}]`, out));
  else if (isObj(value))
    for (const [k, v] of Object.entries(value)) {
      const p = `${path}${keySegment(k)}`;
      if (looksLikeSecret(k)) out.push(p);
      findSecrets(v, p, out);
    }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const HEX40_RE = /^[0-9a-f]{40}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const DEPLOYMENT_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

function readLast(c: Checker, v: unknown, path: string): PublishedRecord | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isObj(v)) {
    c.err(path, 'esperado objeto');
    return undefined;
  }
  c.unknownKeys(v, ['at', 'commit', 'deployment', 'files', 'bytes', 'buildJson'], path);
  const before = c.errors.length;
  const at = c.str(v, 'at', path, ISO_RE, 'data (ISO 8601 UTC)', true);
  const commit = c.str(v, 'commit', path, HEX40_RE, 'commit', false);
  const deployment = c.str(v, 'deployment', path, DEPLOYMENT_RE, 'implantação', false);
  const buildJson = c.str(v, 'buildJson', path, HEX64_RE, 'sha256 do build.json', true);
  const num = (k: string): number | undefined => {
    const n = v[k];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0) return n;
    c.err(`${path}.${k}`, 'esperado inteiro ≥ 0');
    return undefined;
  };
  const files = num('files');
  const bytes = num('bytes');
  if (c.errors.length > before || at === undefined || buildJson === undefined) return undefined;
  if (files === undefined || bytes === undefined) return undefined;
  return {
    at,
    ...(commit !== undefined ? { commit } : {}),
    ...(deployment !== undefined ? { deployment } : {}),
    files,
    bytes,
    buildJson,
  };
}

const COMMON_KEYS = ['id', 'kind', 'siteUrl', 'last'] as const;

function readTarget(c: Checker, t: unknown, path: string): DeployTarget | undefined {
  if (!isObj(t)) {
    c.err(path, 'alvo: esperado objeto');
    return undefined;
  }
  const kind = t.kind;
  if (typeof kind !== 'string' || !(TARGET_KINDS as readonly string[]).includes(kind)) {
    const name = typeof kind === 'string' && ECHO_SAFE_RE.test(kind) ? ` "${kind}"` : '';
    c.warn(path, `alvo de tipo desconhecido${name} (de um editor mais novo?) — ignorado`);
    return undefined;
  }
  const before = c.errors.length;
  const id = c.str(t, 'id', path, TARGET_ID_RE, 'id do alvo', true);
  let siteUrl: string | undefined;
  if (t.siteUrl !== undefined && t.siteUrl !== null) {
    if (typeof t.siteUrl !== 'string') c.err(`${path}.siteUrl`, 'endereço do site: esperado texto');
    else {
      const p = siteUrlProblem(t.siteUrl);
      if (p) c.err(`${path}.siteUrl`, `endereço do site ${p}`);
      else siteUrl = t.siteUrl;
    }
  }
  const last = readLast(c, t.last, `${path}.last`);
  const common = { ...(siteUrl !== undefined ? { siteUrl } : {}), ...(last !== undefined ? { last } : {}) };
  const account = (host: HostId): AccountKey | undefined => {
    const a = c.str(t, 'account', path, ACCOUNT_RE, 'conta', true);
    if (a === undefined) return undefined;
    if (!a.startsWith(`${host}:`)) {
      c.err(`${path}.account`, `conta de outra hospedagem (esperado "${host}:…")`);
      return undefined;
    }
    return a as AccountKey;
  };
  let out: DeployTarget | undefined;
  switch (kind as TargetKind) {
    case 'github-pages': {
      c.unknownKeys(
        t,
        [...COMMON_KEYS, 'account', 'owner', 'repo', 'branch', 'mode', 'history', 'visibility', 'cname'],
        path,
      );
      const acc = account('github');
      const owner = c.str(t, 'owner', path, GITHUB_OWNER_RE, 'dono do repositório', true);
      const repo = c.str(t, 'repo', path, GITHUB_REPO_RE, 'repositório', true);
      const branch = t.branch === undefined ? 'main' : c.str(t, 'branch', path, GIT_BRANCH_RE, 'branch', true);
      const mode = c.oneOf(t, 'mode', path, ['branch', 'workflow'] as const, 'branch');
      const history = c.oneOf(t, 'history', path, ['current-only', 'keep'] as const, 'current-only');
      const visibility =
        t.visibility === undefined
          ? undefined
          : c.oneOf(t, 'visibility', path, ['public', 'private'] as const, 'public');
      let cname: string | null | undefined;
      if (t.cname === null) cname = null;
      else if (t.cname !== undefined) cname = c.str(t, 'cname', path, DOMAIN_RE, 'domínio próprio', true);
      if (acc && owner && repo && acc !== `github:${owner}/${repo}`)
        c.err(
          `${path}.account`,
          'a conta precisa ser "github:<owner>/<repo>" com o owner e o repo deste mesmo alvo (um token por repositório)',
        );
      if (id && acc && owner && repo && branch) {
        const target: GitHubPagesTarget = {
          id,
          kind: 'github-pages',
          ...common,
          account: acc,
          owner,
          repo,
          branch,
          mode,
          history,
          ...(visibility !== undefined ? { visibility } : {}),
          ...(cname !== undefined ? { cname } : {}),
        };
        out = target;
      }
      break;
    }
    case 'cloudflare-workers': {
      c.unknownKeys(t, [...COMMON_KEYS, 'account', 'script'], path);
      const acc = account('cloudflare');
      const script = c.str(t, 'script', path, CLOUDFLARE_SCRIPT_RE, 'nome do script', true);
      if (id && acc && script) {
        const target: CloudflareWorkersTarget = { id, kind: 'cloudflare-workers', ...common, account: acc, script };
        out = target;
      }
      break;
    }
    case 'vercel': {
      c.unknownKeys(t, [...COMMON_KEYS, 'account', 'project'], path);
      const acc = account('vercel');
      const project = c.str(t, 'project', path, VERCEL_PROJECT_RE, 'projeto', true);
      if (id && acc && project) {
        const target: VercelTarget = { id, kind: 'vercel', ...common, account: acc, project };
        out = target;
      }
      break;
    }
    case 'itch-zip': {
      c.unknownKeys(t, [...COMMON_KEYS, 'page', 'packMedia'], path);
      let page: string | undefined;
      if (t.page !== undefined && t.page !== null) {
        if (typeof t.page !== 'string' || siteUrlProblem(t.page.endsWith('/') ? t.page : `${t.page}/`))
          c.err(`${path}.page`, 'página do itch.io: esperado https://<usuário>.itch.io/<jogo>');
        else page = t.page;
      }
      // Depois da F8 (PE43, plantão): agrupar as imagens em pacotes ('auto' = só quando passaria de 1.000 arquivos)
      let packMedia: ItchZipTarget['packMedia'];
      if (t.packMedia !== undefined && t.packMedia !== null) {
        if (t.packMedia === 'auto' || t.packMedia === 'always' || t.packMedia === 'never') packMedia = t.packMedia;
        else c.err(`${path}.packMedia`, 'agrupar imagens: esperado "auto", "always" ou "never"');
      }
      if (id) {
        const target: ItchZipTarget = {
          id,
          kind: 'itch-zip',
          ...common,
          ...(page !== undefined ? { page } : {}),
          ...(packMedia !== undefined ? { packMedia } : {}),
        };
        out = target;
      }
      break;
    }
    case 'zip': {
      c.unknownKeys(t, [...COMMON_KEYS], path);
      if (id) {
        const target: ZipTarget = { id, kind: 'zip', ...common };
        out = target;
      }
      break;
    }
  }
  return c.errors.length > before ? undefined : out;
}

/**
 * Valida o JSON recém-lido de um `publish.json` (dado NÃO confiável): versão, alvos por `kind`, `account` pela
 * `ACCOUNT_RE` (e igual a `github:<owner>/<repo>` no GitHub), `siteUrl` `https://…/`, ids únicos, `default`
 * existente; `hideFromSearch` ausente = `true`. Campo desconhecido = aviso, nunca usado. Texto com cara de token =
 * ERRO (o arquivo nunca leva segredo).
 */
export function validatePublishFile(json: unknown): ValidationResult<PublishFile> {
  const c = new Checker();
  if (!isObj(json)) {
    c.err('$', 'publish.json: esperado um objeto');
    return { ok: false, errors: c.errors, warnings: c.warnings };
  }
  const secrets: string[] = [];
  findSecrets(json, '$', secrets);
  for (const p of new Set(secrets))
    c.err(p, 'parece um token: o publish.json nunca guarda segredo (ele fica no cofre do PC)');
  c.unknownKeys(json, ['version', 'default', 'hideFromSearch', 'targets'], '$');
  if (json.version !== PUBLISH_FILE_VERSION) {
    const v = json.version;
    const shown =
      typeof v === 'number' && Number.isFinite(v)
        ? ` ${v}`
        : typeof v === 'string' && ECHO_SAFE_RE.test(v)
          ? ` "${v}"`
          : '';
    c.err('$.version', `versão${shown} não suportada (esperado ${PUBLISH_FILE_VERSION})`);
  }
  let hideFromSearch = true;
  if (json.hideFromSearch !== undefined) {
    if (typeof json.hideFromSearch === 'boolean') hideFromSearch = json.hideFromSearch;
    else c.err('$.hideFromSearch', 'esperado verdadeiro ou falso');
  }
  const targets: DeployTarget[] = [];
  if (json.targets === undefined) {
    // sem alvos: arquivo recém-criado
  } else if (!Array.isArray(json.targets)) c.err('$.targets', 'esperado lista');
  else {
    const seen = new Set<string>();
    json.targets.forEach((t, i) => {
      const r = readTarget(c, t, `$.targets[${i}]`);
      if (!r) return;
      if (seen.has(r.id)) c.err(`$.targets[${i}].id`, 'id de alvo repetido (cada alvo precisa de um id próprio)');
      seen.add(r.id);
      targets.push(r);
    });
  }
  let def: string | undefined;
  if (json.default !== undefined && json.default !== null) {
    if (typeof json.default !== 'string' || !TARGET_ID_RE.test(json.default)) c.err('$.default', 'id de alvo inválido');
    else if (!targets.some((t) => t.id === json.default))
      c.err('$.default', 'o alvo padrão não existe na lista de alvos');
    else def = json.default;
  }
  if (c.errors.length) return { ok: false, errors: c.errors, warnings: c.warnings };
  const value: PublishFile = {
    version: PUBLISH_FILE_VERSION,
    ...(def !== undefined ? { default: def } : {}),
    hideFromSearch,
    targets,
  };
  return { ok: true, value, warnings: c.warnings };
}

/** Ordem canônica das chaves de um alvo e do `last`. */
const TARGET_KEY_ORDER = [
  'id',
  'kind',
  'account',
  'owner',
  'repo',
  'branch',
  'mode',
  'history',
  'visibility',
  'script',
  'project',
  'page',
  'packMedia',
  'siteUrl',
  'cname',
  'last',
] as const;
const LAST_KEY_ORDER = ['at', 'commit', 'deployment', 'files', 'bytes', 'buildJson'] as const;

function ordered(obj: object, keys: readonly string[]): Json {
  const src = obj as Json;
  const out: Json = {};
  for (const k of keys) if (src[k] !== undefined) out[k] = src[k];
  return out;
}

/** Serialização canônica (chaves em ordem fixa, 2 espaços, `\n` no fim) — o editor grava sempre igual. */
export function serializePublishFile(file: PublishFile): string {
  const targets = file.targets.map((t) => {
    const o = ordered(t, TARGET_KEY_ORDER);
    if (t.last) o.last = ordered(t.last, LAST_KEY_ORDER);
    return o;
  });
  const out: Json = { version: file.version };
  if (file.default !== undefined) out.default = file.default;
  out.hideFromSearch = file.hideFromSearch;
  out.targets = targets;
  return `${JSON.stringify(out, null, 2)}\n`;
}
