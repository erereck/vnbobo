/**
 * CANÁRIO (PLANO_F7 regra 3, F7_DESENHO §5): um token SINTÉTICO conhecido passa pelo fluxo inteiro contra as
 * hospedagens falsas e uma varredura de TODAS as saídas (arquivos do projeto, do site e do cofre, logs, respostas
 * HTTP, objetos git, argv E ambiente de cada filho, stdout/stderr deles — inclusive num caso de "script quebrado") acha
 * 0 ocorrências em texto, base64 (as 3 fases de alinhamento, alfabeto comum e de URL), hex e URL-encoding.
 *
 * Aqui ficam o valor sintético, as FORMAS em que ele pode vazar e a varredura — infraestrutura de teste do S0
 * (arquiteto da F7, 17/10/2026); cada tarefa que toca rede (D1, B1, D2, AC1) escreve o SEU teste de canário com ela.
 *
 * Atenção: objetos git ficam comprimidos (zlib) — varra-os DEPOIS de descomprimir (o zlib esconde o texto); o mesmo
 * para qualquer saída comprimida.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Token SINTÉTICO no formato fine-grained do GitHub (o redator o pega também pelo formato). Nunca é um token de
 * verdade e não autentica em lugar nenhum — só as hospedagens FALSAS o aceitam.
 */
export const CANARY_TOKEN = 'github_pat_VNBOBOCANARIO_sintetico_0123456789_abcdefghijklmnopqrstuvwxyz_ABCDEFGHIJ';

/**
 * Segredo SINTÉTICO sem prefixo conhecido (como um token do Cloudflare/Vercel ou um `jwt` de sessão): só o REGISTRO
 * no redator (`registerSecret`) o pega — prova que o redator não depende só dos formatos.
 */
export const CANARY_OPAQUE = 'VnboboCanarioOpaco0sintetico0Zq7Xw4Pv9Lm2Ty8Rb6Hd3';

export const CANARY_SECRETS: readonly string[] = [CANARY_TOKEN, CANARY_OPAQUE];

export type CanaryForm = 'text' | 'base64' | 'base64url' | 'hex' | 'hex-upper' | 'url' | 'utf16le' | 'utf16le-base64';

export interface CanaryNeedle {
  readonly form: CanaryForm;
  /** Fase do base64: quantos bytes de OUTRO dado vêm antes do segredo no mesmo grupo de 3 (0, 1 ou 2). */
  readonly phase?: 0 | 1 | 2;
  /** Texto a procurar (ASCII, ou latin1 dos bytes na forma `utf16le`). */
  readonly needle: string;
}

/** Menor agulha aceita: abaixo disso a busca daria falso positivo. */
const MIN_NEEDLE = 16;

/**
 * O pedaço do base64 que aparece SEMPRE que `bytes` está no fluxo com `phase` bytes de outro dado antes dele no mesmo
 * grupo de 3: pula os bytes que dividem grupo com o dado vizinho e fica só com grupos inteiros do segredo.
 */
function base64Core(bytes: Buffer, phase: 0 | 1 | 2, url: boolean): string {
  const skip = (3 - phase) % 3;
  const body = bytes.subarray(skip);
  const whole = body.subarray(0, body.length - (body.length % 3));
  return whole.toString(url ? 'base64url' : 'base64');
}

/** Todas as formas em que `secret` pode vazar. */
export function canaryForms(secret: string): CanaryNeedle[] {
  const utf8 = Buffer.from(secret, 'utf8');
  const utf16 = Buffer.from(secret, 'utf16le');
  const out: CanaryNeedle[] = [
    { form: 'text', needle: secret },
    { form: 'hex', needle: utf8.toString('hex') },
    { form: 'hex-upper', needle: utf8.toString('hex').toUpperCase() },
    { form: 'url', needle: encodeURIComponent(secret) },
    { form: 'utf16le', needle: utf16.toString('latin1') },
  ];
  for (const phase of [0, 1, 2] as const) {
    out.push({ form: 'base64', phase, needle: base64Core(utf8, phase, false) });
    out.push({ form: 'base64url', phase, needle: base64Core(utf8, phase, true) });
    // A PowerShell recebe `-EncodedCommand` em base64 de UTF-16LE: o segredo NUNCA pode estar lá.
    out.push({ form: 'utf16le-base64', phase, needle: base64Core(utf16, phase, false) });
  }
  const seen = new Set<string>();
  return out.filter((n) => {
    if (n.needle.length < MIN_NEEDLE) throw new Error(`segredo curto demais para o canário (forma ${n.form})`);
    if (seen.has(`${n.form}:${n.needle}`)) return false;
    seen.add(`${n.form}:${n.needle}`);
    return true;
  });
}

export interface CanaryHit {
  /** Índice em `secrets`. */
  readonly secret: number;
  readonly form: CanaryForm;
  readonly phase?: 0 | 1 | 2;
}

/** Procura os segredos (em todas as formas) num texto ou em bytes. `[]` = limpo. */
export function findCanary(haystack: string | Uint8Array, secrets: readonly string[] = CANARY_SECRETS): CanaryHit[] {
  const text = typeof haystack === 'string' ? haystack : Buffer.from(haystack).toString('latin1');
  const hits: CanaryHit[] = [];
  secrets.forEach((secret, index) => {
    for (const n of canaryForms(secret)) {
      if (!text.includes(n.needle)) continue;
      hits.push(
        n.phase === undefined ? { secret: index, form: n.form } : { secret: index, form: n.form, phase: n.phase },
      );
    }
  });
  return hits;
}

/** Menor PEDAÇO de segredo que `findCanaryFragments` procura (o critério do verificador: 12 caracteres seguidos). */
export const CANARY_FRAGMENT = 12;

export interface CanaryFragmentHit {
  /** Índice em `secrets`. */
  readonly secret: number;
  /** Posição do pedaço no segredo. */
  readonly offset: number;
  readonly fragment: string;
}

/**
 * Procura PEDAÇOS dos segredos (texto puro): qualquer trecho de `window` caracteres seguidos de um segredo no texto
 * = vazamento parcial (ex.: uma mensagem cortada ANTES de passar pelo redator). `findCanary` só acha formas inteiras.
 */
export function findCanaryFragments(
  haystack: string | Uint8Array,
  secrets: readonly string[] = CANARY_SECRETS,
  window: number = CANARY_FRAGMENT,
): CanaryFragmentHit[] {
  const text = typeof haystack === 'string' ? haystack : Buffer.from(haystack).toString('latin1');
  const hits: CanaryFragmentHit[] = [];
  secrets.forEach((secret, index) => {
    for (let at = 0; at + window <= secret.length; at++) {
      const fragment = secret.slice(at, at + window);
      if (text.includes(fragment)) {
        hits.push({ secret: index, offset: at, fragment });
        return; // um por segredo basta
      }
    }
  });
  return hits;
}

export interface CanaryFileHit {
  /** Caminho relativo à pasta varrida, com `/`. */
  readonly file: string;
  readonly hits: readonly CanaryHit[];
}

/** Varre TODOS os arquivos de uma pasta (recursivo). `[]` = limpo. */
export function scanTreeForCanary(dir: string, secrets: readonly string[] = CANARY_SECRETS): CanaryFileHit[] {
  const out: CanaryFileHit[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const hits = findCanary(readFileSync(p), secrets);
        if (hits.length) out.push({ file: relative(dir, p).split(sep).join('/'), hits });
      }
    }
  };
  walk(dir);
  return out;
}

/**
 * Varre o que um processo filho recebeu e devolveu (argv, AMBIENTE, stdout, stderr) — registrado pelo teste num
 * `spawn` falso ou espião. `[]` = limpo.
 */
export function scanChildForCanary(
  child: {
    readonly argv: readonly string[];
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly stdout?: string | Uint8Array;
    readonly stderr?: string | Uint8Array;
  },
  secrets: readonly string[] = CANARY_SECRETS,
): { readonly where: string; readonly hits: readonly CanaryHit[] }[] {
  const parts: [string, string | Uint8Array][] = [['argv', child.argv.join('\u0000')]];
  if (child.env)
    parts.push([
      'env',
      Object.entries(child.env)
        .map(([k, v]) => `${k}=${v ?? ''}`)
        .join('\u0000'),
    ]);
  if (child.stdout !== undefined) parts.push(['stdout', child.stdout]);
  if (child.stderr !== undefined) parts.push(['stderr', child.stderr]);
  return parts.map(([where, data]) => ({ where, hits: findCanary(data, secrets) })).filter((r) => r.hits.length > 0);
}
