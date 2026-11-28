/**
 * Redator (F7_DESENHO §5): TODO texto que sai do servidor — NDJSON do progresso, `log` compartilhado, `catch` genérico
 * do despachante, `Error.message`, relatório, saída de processo filho — passa por aqui.
 *
 * - `[token]` (`REDACTED`) no lugar de (a) os formatos conhecidos — `github_pat_…`, `gh[pousr]_…`, o VALOR de
 *   `Authorization: …`, `Basic …`, `Bearer …`, `x-access-token:…` e `jwt` (`eyJ….….…`) — e (b) todo valor registrado
 *   com `registerSecret`/`Redactor.add`, nas variantes texto, URL-encoding, hex (as duas caixas), UTF-16LE cru e base64
 *   nas 3 fases de alinhamento (alfabeto comum e de URL, de UTF-8 e de UTF-16LE — o `-EncodedCommand`);
 * - o registro vale para o PROCESSO (o `catch` do servidor do editor não sabe qual publicação registrou o quê) e nunca
 *   esquece um valor enquanto o processo vive: um redator criado com `createRedactor()` registra no dele E no do
 *   processo (`{ isolated: true }` só em testes do próprio redator);
 * - valores com menos de `MIN_SECRET` caracteres são ignorados (trocá-los destruiria o texto; credenciais têm ≥ 20);
 * - prova: o canário de `@vnbobo/deploy/testing` (`canaryForms`) — 0 ocorrências em cada forma (`test/redact.test.ts`).
 *
 * D1 (marco 1, 17/10/2026). Puro de Node (só `Buffer` para as variantes) — não entra no `tsconfig.src.json`.
 */
import { REDACTED } from './config.ts';
import type { Redactor } from './types.ts';

/** Menor valor registrável (credenciais têm ≥ 20; `jwt` e `Basic` muito mais). */
export const MIN_SECRET = 8;

/** Menor variante procurada (um pedaço de base64 menor que isto daria falso positivo e não revela o segredo). */
const MIN_NEEDLE = 8;

/** Formatos conhecidos (F7_DESENHO §5) — trocados mesmo sem registro. */
const KNOWN_FORMATS: readonly (readonly [RegExp, string])[] = [
  [/github_pat_[A-Za-z0-9_]{20,}/g, REDACTED],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, REDACTED],
  // valor inteiro de um cabeçalho/campo `Authorization` (com ou sem esquema; até o fim da linha ou da aspa)
  [/(\bauthorization["']?\s*[:=]\s*["']?)[^\r\n"']+/gi, `$1${REDACTED}`],
  [/\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]{12,}/g, `$1 ${REDACTED}`],
  [/x-access-token:[^\s@"'/]+/gi, `x-access-token:${REDACTED}`],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, REDACTED],
];

/** Pedaço do base64 que aparece SEMPRE que `bytes` está num fluxo com `phase` bytes de outro dado antes no grupo de 3. */
function base64Core(bytes: Buffer, phase: 0 | 1 | 2, url: boolean): string {
  const skip = (3 - phase) % 3;
  const body = bytes.subarray(skip);
  const whole = body.subarray(0, body.length - (body.length % 3));
  return whole.toString(url ? 'base64url' : 'base64');
}

/** Todas as variantes em que `secret` pode aparecer num texto. */
export function secretVariants(secret: string): string[] {
  const utf8 = Buffer.from(secret, 'utf8');
  const utf16 = Buffer.from(secret, 'utf16le');
  const out = new Set<string>([
    secret,
    encodeURIComponent(secret),
    utf8.toString('hex'),
    utf8.toString('hex').toUpperCase(),
    utf16.toString('latin1'),
  ]);
  for (const phase of [0, 1, 2] as const) {
    out.add(base64Core(utf8, phase, false));
    out.add(base64Core(utf8, phase, true));
    out.add(base64Core(utf16, phase, false));
    out.add(base64Core(utf16, phase, true));
  }
  return [...out].filter((n) => n.length >= MIN_NEEDLE);
}

class RedactorImpl implements Redactor {
  private readonly needles = new Set<string>();
  private sorted: string[] = [];
  private readonly parent: RedactorImpl | null;

  constructor(parent: RedactorImpl | null) {
    this.parent = parent;
  }

  add(secret: string): void {
    this.parent?.add(secret);
    if (typeof secret !== 'string' || secret.length < MIN_SECRET) return;
    let grew = false;
    for (const n of secretVariants(secret)) {
      if (this.needles.has(n)) continue;
      this.needles.add(n);
      grew = true;
    }
    if (grew) this.sorted = [...this.needles].sort((a, b) => b.length - a.length);
  }

  redact(text: string): string {
    let out = String(text);
    // valores registrados primeiro (os mais longos antes): um segredo com prefixo conhecido sai inteiro
    for (const n of this.sorted) if (out.includes(n)) out = out.split(n).join(REDACTED);
    for (const [re, to] of KNOWN_FORMATS) out = out.replace(re, to);
    return out;
  }
}

/** Redator do PROCESSO (o `catch` do servidor e o `log` compartilhado usam este). */
const PROCESS_REDACTOR = new RedactorImpl(null);

export interface RedactorOptions {
  /** `true` = NÃO registra também no redator do processo (só testes do próprio redator). */
  readonly isolated?: boolean;
}

/**
 * Redator de um fluxo. Todo valor registrado nele vai TAMBÉM para o do processo (o `catch` genérico do servidor não
 * sabe qual publicação registrou o quê), a menos que `isolated`.
 */
export function createRedactor(options: RedactorOptions = {}): Redactor {
  return new RedactorImpl(options.isolated ? null : PROCESS_REDACTOR);
}

/** Registra um valor de credencial no redator do PROCESSO, na hora em que ele aparece. */
export function registerSecret(secret: string): void {
  PROCESS_REDACTOR.add(secret);
}

/** Redige com o redator do PROCESSO (formatos conhecidos + todos os valores registrados). */
export function redact(text: string): string {
  return PROCESS_REDACTOR.redact(text);
}

/** O redator do processo como `Redactor` (para injetar onde a API pede um). */
export function processRedactor(): Redactor {
  return PROCESS_REDACTOR;
}
