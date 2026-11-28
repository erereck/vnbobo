/**
 * Erro da publicação com a frase em pt-BR sem jargão e "o que fazer" (PLANO_F7 D1: cada código HTTP mapeado tem uma
 * frase testada — `test/errors.test.ts`). A MENSAGEM já sai sem segredo: `deployError`/`httpError` redigem antes.
 *
 * Texto vindo de FORA (mensagem da hospedagem, erro de rede, `report-status` do git) entra numa frase só por
 * `externalText`: redigido INTEIRO e só depois encurtado — o redator troca agulhas inteiras, e um corte antes dele
 * deixaria um pedaço da credencial ecoada (correção do verificador, 18/10/2026).
 *
 * `DeployError`: S0 (arquiteto da F7). Catálogo (`deployError`, `httpError`, `retryAtFrom`): D1, 17/10/2026.
 */
import { REDACTED } from './config.ts';
import { processRedactor } from './redact.ts';
import type { HostId, Redactor } from './types.ts';

export interface DeployErrorDetails {
  /** Código HTTP que causou o erro, quando houver. */
  readonly httpStatus?: number;
  /** Limite de requisições: quando tentar de novo (ISO 8601) — a tela diz "tente às hh:mm". */
  readonly retryAt?: string;
}

export class DeployError extends Error {
  override readonly name = 'DeployError';
  /** Identificador estável do caso (ex.: `token.expired`). */
  readonly code: string;
  /** O que o usuário faz agora (pt-BR). */
  readonly whatToDo: string;
  readonly httpStatus: number | undefined;
  readonly retryAt: string | undefined;
  constructor(code: string, message: string, whatToDo: string, details: DeployErrorDetails = {}) {
    super(message);
    this.code = code;
    this.whatToDo = whatToDo;
    this.httpStatus = details.httpStatus;
    this.retryAt = details.retryAt;
  }
}

/** Nome da hospedagem na tela. */
export const HOST_LABEL: Readonly<Record<HostId, string>> = {
  github: 'O GitHub',
  cloudflare: 'A Cloudflare',
  vercel: 'A Vercel',
};

/**
 * Redige com o redator do fluxo (se houver) E com o do PROCESSO — `null` não quer dizer "sem redação": o do processo
 * guarda todo valor registrado por qualquer fluxo (F7_DESENHO §5).
 */
function redactBoth(redactor: Redactor | null, text: string): string {
  const proc = processRedactor();
  const once = redactor && redactor !== proc ? redactor.redact(text) : text;
  return proc.redact(once);
}

/** Erro com mensagem e "o que fazer" já REDIGIDOS (pelo redator do fluxo e pelo do processo). */
export function deployError(
  redactor: Redactor | null,
  code: string,
  message: string,
  whatToDo: string,
  details: DeployErrorDetails = {},
): DeployError {
  return new DeployError(code, redactBoth(redactor, message), redactBoth(redactor, whatToDo), details);
}

/**
 * Texto vindo de FORA (hospedagem, rede, git) pronto para entrar numa frase: redigido INTEIRO, espaços juntados,
 * redigido de novo (juntar espaços não pode formar um valor) e SÓ ENTÃO cortado em `max` caracteres (com "…").
 * Cortar antes deixaria um pedaço de credencial que o redator não reconhece mais.
 */
export function externalText(redactor: Redactor | null, text: string, max: number): string {
  const clean = redactBoth(redactor, redactBoth(redactor, String(text)).replace(/\s+/g, ' ').trim());
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  let cut = chars.slice(0, max).join('');
  // não deixa um "[tok" pela metade no fim (só estética: o valor já foi trocado)
  const open = cut.lastIndexOf('[');
  if (open >= 0 && cut.length - open < REDACTED.length && REDACTED.startsWith(cut.slice(open)))
    cut = cut.slice(0, open);
  return `${cut}…`;
}

/** "às 14:05" (hora local do PC, pt-BR) de uma data ISO. */
export function clockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'daqui a alguns minutos';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Quando tentar de novo, pelos cabeçalhos da hospedagem: `retry-after` (segundos ou data HTTP),
 * `x-ratelimit-reset` (segundos desde 1970 — GitHub, Vercel). `null` = a hospedagem não disse.
 */
export function retryAtFrom(headers: Readonly<Record<string, string>>, now: Date = new Date()): string | null {
  const ra = headers['retry-after'];
  if (ra !== undefined) {
    const secs = Number(ra);
    if (Number.isFinite(secs)) return new Date(now.getTime() + Math.max(0, secs) * 1000).toISOString();
    const at = Date.parse(ra);
    if (!Number.isNaN(at)) return new Date(at).toISOString();
  }
  const reset = headers['x-ratelimit-reset'];
  if (reset !== undefined && Number.isFinite(Number(reset))) return new Date(Number(reset) * 1000).toISOString();
  return null;
}

/** O que o pedido estava fazendo (para a frase), sem dado do usuário além do nome do recurso. */
export interface HttpErrorContext {
  /** Recurso alvo na tela: `fulano/subteste`, o script, o projeto. */
  readonly resource?: string;
  /** `true` = a resposta indicou limite de requisições (403 do GitHub com `x-ratelimit-remaining: 0` ou "rate limit"). */
  readonly rateLimited?: boolean;
  readonly retryAt?: string | null;
  /** Mensagem da hospedagem (inglês, curta) — anexada entre parênteses depois de redigida. */
  readonly hostMessage?: string;
}

/** Tamanho máximo (caracteres) da mensagem da hospedagem numa frase — cortada DEPOIS de redigida. */
export const HOST_MESSAGE_MAX = 160;
/** Tamanho máximo da causa de uma queda de rede numa frase — cortada DEPOIS de redigida. */
export const NETWORK_MESSAGE_MAX = 120;

const TOKEN_HELP: Readonly<Record<HostId, string>> = {
  github:
    'Crie um token novo (Contas de publicação › GitHub › Criar o token: Contents e Pages com "Read and write", só este repositório) e conecte de novo.',
  cloudflare:
    'Crie um token novo na Cloudflare (My Profile › API Tokens, permissão "Workers Scripts: Edit") e conecte de novo.',
  vercel: 'Crie um token novo na Vercel (Account Settings › Tokens) e conecte de novo.',
};

const PERMISSION_HELP: Readonly<Record<HostId, string>> = {
  github:
    'No GitHub, edite o token: Repository access › "Only select repositories" com este repositório; Permissions › Contents e Pages: "Read and write".',
  cloudflare: 'Na Cloudflare, edite o token e dê a permissão "Workers Scripts: Edit" para a conta.',
  vercel: 'Confira se o token é da conta (ou do time) dona do projeto.',
};

/**
 * Erro de uma resposta HTTP da hospedagem, com a frase do caso (cada código mapeado tem teste). A mensagem da
 * hospedagem, quando houver, vai redigida e encurtada no fim.
 */
export function httpError(
  redactor: Redactor | null,
  host: HostId,
  status: number,
  ctx: HttpErrorContext = {},
): DeployError {
  const who = HOST_LABEL[host];
  const res = ctx.resource ? ` (${ctx.resource})` : '';
  // o texto da hospedagem (em inglês) vai como "detalhe técnico" — e nem vai quando só repete o código (ex.: "Not
  // Found" no 404, que a frase do caso já explica): W15, achado de produto da AC1
  const extra =
    ctx.hostMessage && !isReasonPhrase(status, ctx.hostMessage)
      ? ` (detalhe técnico: "${externalText(redactor, ctx.hostMessage, HOST_MESSAGE_MAX)}")`
      : '';
  const details: DeployErrorDetails = ctx.retryAt
    ? { httpStatus: status, retryAt: ctx.retryAt }
    : { httpStatus: status };
  const mk = (code: string, message: string, whatToDo: string): DeployError =>
    deployError(redactor, code, `${message}${extra}`, whatToDo, details);
  if (status === 429 || ((status === 403 || status === 503) && ctx.rateLimited)) {
    const when = ctx.retryAt ? `às ${clockTime(ctx.retryAt)}` : 'daqui a alguns minutos';
    return mk(
      'rateLimit',
      `${who} pediu para esperar: o limite de pedidos por hora foi atingido.`,
      `Nada foi perdido. Tente de novo ${when}.`,
    );
  }
  switch (status) {
    case 400:
      return mk(
        'request.invalid',
        `${who} não aceitou o pedido${res}.`,
        'Confira o nome do repositório/projeto e publique de novo; se continuar, avise quem cuida do VNbobo.',
      );
    case 401:
      return mk(
        'token.invalid',
        `${who} recusou o token: ele venceu, foi apagado ou foi colado errado.`,
        TOKEN_HELP[host],
      );
    case 402:
      return mk(
        'plan.required',
        `${who} pede um plano pago para isso${res}.`,
        'Publique em outra hospedagem (GitHub Pages ou Cloudflare) ou confira o plano da conta.',
      );
    case 403:
      return mk('permission.denied', `O token não tem permissão para isso${res}.`, PERMISSION_HELP[host]);
    case 404:
      return mk(
        'notFound',
        `${host === 'github' ? 'O repositório' : 'O recurso'}${res} não existe ou o token não o alcança.`,
        host === 'github'
          ? 'Confira o nome; se o repositório é novo, inclua-o no token (Repository access › Only select repositories).'
          : 'Confira o nome e se o token é da conta certa.',
      );
    case 409:
      return mk(
        'conflict',
        `${who} recusou: o destino mudou enquanto o VNbobo trabalhava${res}.`,
        'Publique de novo: o resumo novo mostra o que está no ar agora.',
      );
    case 413:
      return mk(
        'tooLarge',
        `${who} recusou um arquivo grande demais${res}.`,
        'Confira os limites da hospedagem no resumo; arquivos grandes pedem GitHub Pages ou Cloudflare.',
      );
    case 422:
      return mk(
        'request.invalid',
        `${who} não aceitou a configuração pedida${res}.`,
        'Confira as configurações do repositório/projeto; se continuar, publique no Cloudflare.',
      );
    default:
      if (status >= 500)
        return mk(
          'host.down',
          `${who} está com problemas agora (erro ${status}).`,
          'Espere alguns minutos e publique de novo: só o que faltou será enviado.',
        );
      return mk(
        'host.unexpected',
        `${who} respondeu de um jeito inesperado (código ${status})${res}.`,
        'Publique de novo; se continuar, avise quem cuida do VNbobo.',
      );
  }
}

/** A frase padrão do HTTP para o código (o que a hospedagem manda quando não tem nada a acrescentar). */
const REASON_PHRASES: Readonly<Record<number, string>> = {
  400: 'bad request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not found',
  409: 'conflict',
  413: 'payload too large',
  422: 'unprocessable entity',
  429: 'too many requests',
  500: 'internal server error',
  502: 'bad gateway',
  503: 'service unavailable',
  504: 'gateway timeout',
};

/** A mensagem da hospedagem só repete a frase padrão do código? (então não acrescenta nada à frase do caso) */
export function isReasonPhrase(status: number, text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[."']/g, '');
  return t === '' || t === REASON_PHRASES[status] || t === `${status} ${REASON_PHRASES[status] ?? ''}`.trim();
}

/** Códigos de rede do Node (o `cause` do `fetch failed`) em pt-BR. */
const NETWORK_CAUSES: readonly [RegExp, string][] = [
  [/ENOTFOUND|EAI_AGAIN/, 'o endereço não foi encontrado — o computador está sem internet?'],
  [/ECONNREFUSED/, 'a conexão foi recusada'],
  [/ECONNRESET|EPIPE|socket hang up|UND_ERR_SOCKET|other side closed/i, 'a conexão foi cortada no meio'],
  [/ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|timeout/i, 'demorou demais para responder'],
  [/CERT|SSL|TLS/i, 'a conexão segura (certificado) falhou'],
];

/**
 * A causa de uma queda de rede para a frase: os códigos conhecidos em pt-BR; o genérico "fetch failed" do Node (que não
 * diz nada) some; o resto vai como "detalhe técnico" — redigido e curto (W15, achado de produto da AC1).
 */
export function networkCause(redactor: Redactor | null, cause: unknown): string {
  const codes: string[] = [];
  let c: unknown = cause;
  for (let i = 0; i < 4 && c instanceof Error; i++) {
    const code = (c as { code?: unknown }).code;
    codes.push(typeof code === 'string' ? code : '', c.message);
    c = (c as { cause?: unknown }).cause;
  }
  const all = codes.join(' ');
  for (const [re, text] of NETWORK_CAUSES) if (re.test(all)) return ` (${text})`;
  const msg = cause instanceof Error ? cause.message.trim() : '';
  if (!msg || /^fetch failed$/i.test(msg)) return '';
  return ` (detalhe técnico: ${externalText(redactor, msg, NETWORK_MESSAGE_MAX)})`;
}

/** Queda de rede / hospedagem fora do ar no meio do caminho. */
export function networkError(redactor: Redactor | null, host: string, cause?: unknown): DeployError {
  const why = networkCause(redactor, cause);
  return deployError(
    redactor,
    'network.down',
    `A conexão com ${host} caiu${why}.`,
    'Confira a internet e publique de novo: o plano é refeito e só o que faltou é enviado.',
  );
}
