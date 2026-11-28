/**
 * Privacidade (DIRECAO #27): nenhum caminho local nem metadado pessoal nos dados do projeto —
 * nem em `alt`, `notes`, `origin` (inclusive o XML de `origin.raw`), nomes de arquivo de assets,
 * textos. Percorre TODAS as strings (e chaves) do `project.json` e dos arquivos de seção.
 *
 * - Pasta de usuário (`C:\Users\<nome>`, `/home/<nome>`, `/Users/<nome>`, `/mnt/c/Users/<nome>` do
 *   WSL, `..\..\Users\<nome>` relativo) → `privacy.localPath` ERRO.
 * - Outro caminho absoluto (`D:\Jogos\…`, `\\servidor\…`, `file://`) → `privacy.localPath` aviso.
 * - E-mail → `privacy.metadata` aviso (nome de arquivo como `sprite@2x.png` não é e-mail).
 * A mensagem MASCARA o nome do usuário (o relatório também não deve espalhar o dado).
 *
 * Custo LINEAR no tamanho da string (strings longas sem espaço — `origin.raw`, notas — não podem
 * travar o build): nenhuma regex daqui recomeça uma varredura longa a cada posição. O e-mail é
 * procurado em volta de cada `@`; a exclusão de URL usa uma máscara calculada numa passada só (em
 * vez de um lookbehind de tamanho variável, que custava O(n) por candidato).
 */
import type { ObjectId, Project, SectionFile, SlideId } from '@vnbobo/format';
import { VERIFY_CODES } from './config.ts';
import type { VerifyIssue } from './types.ts';

const USER_HOME: readonly RegExp[] = [
  /\b[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/\s"'<>|]+/i,
  /(?:^|[\s"'=(>])\/(?:home|Users)\/[^/\s"'<>]+/,
  /\bfile:\/{2,3}(?:[A-Za-z]:\/)?(?:Users|home)\/[^/\s"'<>]+/i,
];
/**
 * WSL (`/mnt/c/Users/<nome>`) e relativo que sobe até a pasta de usuário (`..\..\Users\<nome>`).
 * Maiúscula como o Windows/macOS criam a pasta e FORA de URL (`https://site/Users/x` não é local —
 * conferido por `urlMask`).
 */
const USER_DIR = /(?:^|[\\/])(?:mnt[\\/][a-z][\\/])?(?:Users|Documents and Settings)[\\/][^\\/\s"'<>|]+/g;
const ABSOLUTE_PATH: readonly RegExp[] = [
  /\b[A-Za-z]:\\[^\s"'<>|]*/,
  /\b[A-Za-z]:\/[^\s/"'<>|]/,
  /(?:^|[^\\])\\\\[A-Za-z0-9._$-]+\\[^\s"'<>|]+/,
  /\bfile:\/\//i,
];
/** Domínio de e-mail, ancorado logo depois do `@` (rótulos separados por `.`, TLD de letras). */
const EMAIL_DOMAIN = /[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/y;
/** Caractere da parte local do e-mail (`[A-Za-z0-9._%+-]`). */
const EMAIL_LOCAL = /[A-Za-z0-9._%+-]/;
/** "Domínios" que são extensão de arquivo (`sprite@2x.png`, `icone@3x.webp`): não é e-mail. */
const FILE_EXTENSION =
  /^(?:png|jpe?g|gif|webp|avif|bmp|tiff?|ico|svg|emf|wmf|wav|mp3|m4a|aac|ogg|oga|opus|flac|mp4|m4v|webm|mov|avi|wmv|json|txt|xml|ttf|otf|woff2?|fntdata|pptx?|pptm|ppsm)$/i;

/**
 * Primeiro e-mail de verdade na string (pula nomes de arquivo com `@`). Mesmo resultado da regex
 * `[A-Za-z0-9._%+-]+@domínio` global, mas ancorado em cada `@`: a parte local é a sequência
 * máxima de caracteres locais à esquerda (o `@` não é um deles, então cada caractere é visitado no
 * máximo uma vez) e o domínio é casado com regex ADERENTE logo depois do `@`.
 */
function findEmail(s: string): string | null {
  // onde a próxima parte local pode começar: depois do `@` anterior (que não é caractere local)
  // ou, se ali houve um casamento descartado, depois dele (a regex global retoma do fim do casamento)
  let from = 0;
  for (let at = s.indexOf('@'); at !== -1; at = s.indexOf('@', at + 1)) {
    let start = at;
    while (start > from && EMAIL_LOCAL.test(s[start - 1] as string)) start--;
    from = at + 1;
    if (start === at) continue;
    EMAIL_DOMAIN.lastIndex = at + 1;
    const domain = EMAIL_DOMAIN.exec(s);
    if (!domain) continue;
    const tld = domain[0].slice(domain[0].lastIndexOf('.') + 1);
    if (!FILE_EXTENSION.test(tld)) return `${s.slice(start, at)}@${domain[0]}`;
    from = at + 1 + domain[0].length;
  }
  return null;
}

/** Caractere que encerra uma URL (o `[^\s"'<>]` da regra "fora de URL"). */
const URL_END = /[\s"'<>]/;
/** Caractere de esquema de URL (`[A-Za-z0-9+.-]`). */
const SCHEME_CHAR = /[A-Za-z0-9+.-]/;
const LETTER = /[A-Za-z]/;

/**
 * `mask[p] = 1` se o texto ANTES da posição `p` termina em `esquema://` seguido de caracteres que
 * não encerram URL — o antigo lookbehind `(?<![A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'<>]*)`. O esquema
 * vale se a sequência de caracteres de esquema que termina no `:` tem alguma letra (ela pode
 * começar ali). Uma passada só.
 */
function urlMask(s: string): Uint8Array {
  const mask = new Uint8Array(s.length + 1);
  let inside = false;
  let schemeHasLetter = false; // a sequência de caracteres de esquema que termina aqui tem letra
  let opensAt = -1; // posição em que um `esquema://` recém-visto começa a valer
  for (let p = 0; p <= s.length; p++) {
    if (p === opensAt) inside = true;
    mask[p] = inside ? 1 : 0;
    if (p === s.length) break;
    const c = s[p] as string;
    if (URL_END.test(c)) {
      inside = false;
      schemeHasLetter = false;
      continue;
    }
    if (c === ':' && schemeHasLetter && s.startsWith('//', p + 1)) opensAt = p + 3;
    if (SCHEME_CHAR.test(c)) schemeHasLetter ||= LETTER.test(c);
    else schemeHasLetter = false;
  }
  return mask;
}

/** Pasta de usuário WSL/relativa fora de URL (`USER_DIR` + `urlMask`). */
function findUserDir(s: string): string | null {
  let mask: Uint8Array | null = null;
  USER_DIR.lastIndex = 0;
  for (let m = USER_DIR.exec(s); m; m = USER_DIR.exec(s)) {
    mask ??= urlMask(s);
    if (mask[m.index] !== 1) return m[0];
    USER_DIR.lastIndex = m.index + 1;
  }
  return null;
}

interface Ctx {
  slideId?: SlideId;
  objectId?: ObjectId;
}

/** Mascara o nome do usuário e encurta o trecho. */
function redact(match: string): string {
  const masked = match.replace(
    /((?:Users|Documents and Settings|home)[\\/]+)([^\\/\s"'<>|]+)/i,
    (_m, dir: string, user: string) => `${dir}${user.slice(0, 1)}…`,
  );
  return masked.length > 60 ? `${masked.slice(0, 57)}…` : masked;
}

function firstMatch(s: string, patterns: readonly RegExp[]): string | null {
  for (const re of patterns) {
    const m = re.exec(s);
    if (m) return m[0].replace(/^[\s"'=(>]/, '');
  }
  return null;
}

function isObjectLike(v: Record<string, unknown>): boolean {
  return typeof v['id'] === 'string' && typeof v['kind'] === 'string' && typeof v['x'] === 'number';
}

function scan(value: unknown, path: string, ctx: Ctx, out: VerifyIssue[]): void {
  if (typeof value === 'string') return checkString(value, path, ctx, out);
  if (Array.isArray(value)) {
    value.forEach((v, i) => scan(v, `${path}[${i}]`, ctx, out));
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const rec = value as Record<string, unknown>;
  const here: Ctx = isObjectLike(rec) ? { ...ctx, objectId: rec['id'] as string } : ctx;
  for (const [k, v] of Object.entries(rec)) {
    const p = /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`;
    checkString(k, `${p} (chave)`, here, out);
    scan(v, p, here, out);
  }
}

/** Todo padrão daqui precisa de pelo menos um destes caracteres (filtro barato antes das regex). */
const CANDIDATE = /[:\\/@]/;

function checkString(s: string, path: string, ctx: Ctx, out: VerifyIssue[]): void {
  if (s.length < 3 || !CANDIDATE.test(s)) return;
  const at = {
    path,
    ...(ctx.slideId !== undefined ? { slideId: ctx.slideId } : {}),
    ...(ctx.objectId !== undefined ? { objectId: ctx.objectId } : {}),
  };
  const home = firstMatch(s, USER_HOME) ?? findUserDir(s);
  if (home !== null)
    out.push({
      code: 'privacy.localPath',
      severity: 'error',
      message: `caminho de pasta de usuário em ${path}: "${redact(home)}"`,
      ...at,
    });
  else {
    const abs = firstMatch(s, ABSOLUTE_PATH);
    if (abs !== null)
      out.push({
        code: 'privacy.localPath',
        severity: 'warn',
        message: `caminho absoluto em ${path}: "${redact(abs)}"`,
        ...at,
      });
  }
  const email = findEmail(s);
  if (email !== null)
    out.push({
      code: 'privacy.metadata',
      severity: VERIFY_CODES['privacy.metadata'].severity,
      message: `e-mail em ${path}: "${email.replace(/^(.).*@/, '$1…@')}"`,
      ...at,
    });
}

/** Metadados privados: caminhos `C:\Users\…`, e-mails, nomes de arquivo locais em alt/notas/origens. */
export function checkPrivacy(project: Project, sections: readonly SectionFile[]): VerifyIssue[] {
  const out: VerifyIssue[] = [];
  scan(project, 'project.json#$', {}, out);
  for (const f of sections) {
    const file = project.chapters.find((c) => c.id === f.chapter)?.sections.find((s) => s.id === f.section)?.file;
    const base = `${file ?? `chapters/${f.chapter}/${f.section}.json`}#$`;
    checkString(f.chapter, `${base}.chapter`, {}, out);
    checkString(f.section, `${base}.section`, {}, out);
    f.slides.forEach((slide, i) => scan(slide, `${base}.slides[${i}]`, { slideId: slide.id }, out));
  }
  return out;
}
