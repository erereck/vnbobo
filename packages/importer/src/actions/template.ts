/**
 * Templates de ação dos perfis (`ActionTemplate`, FORMATO §11.1): substituição de
 * placeholders + validação da ação resultante com o validador do formato.
 *
 * Placeholders (em QUALQUER string do template, numa única passada — o valor substituído
 * nunca é reprocessado):
 * - `$1`…`$9`: grupos capturados (`captures[n]`, como num `RegExpExecArray`).
 * - `$slide(N)`: ID estável do slide de número N (posição 1-based no arquivo do capítulo,
 *   CONTANDO ocultos — a numeração do VBA). N = `1`..`9` (captura), `#123` (literal),
 *   `+1`/`-2` (relativo ao slide atual) ou `text:Nome` (texto do shape "Nome" no slide).
 * - `$text(Nome)`: texto do shape "Nome" no mesmo slide.
 * - `$shapeName`, `$parentName`, `$slideId`, `$objectId`, `$chapter`.
 * - Extensões do importador (T05, documentadas no CONTRACT): `$id(Nome)` = ObjectId do
 *   shape "Nome" no mesmo slide; `$shapeText` = texto do próprio shape; `$target` = destino
 *   do hyperlink nativo (regras `jump:*`); `$vba(Proc,N)` = N-ésimo literal de texto
 *   (1-based, contando todos) do corpo do procedimento `Proc` (ou `Mod.Proc`) no VBA do
 *   arquivo — mensagens e códigos do jogo são lidos do ORIGINAL, não ficam no perfil; chaves
 *   saem dobradas (`{{`/`}}`), para uso em texto com interpolação (`message`, `setText`);
 *   `$vbaq(Proc,N)` = o mesmo como literal de texto de EXPRESSÃO (`"…"` com escapes).
 * - Uma string que é EXATAMENTE `$num(X)` vira número (X = `1`..`9`, `#123`, `text:Nome`).
 *
 * Erro de resolução → `{ error, code }` (o chamador grava `unsupported` + `UnresolvedRef`).
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import {
  runValidator,
  schemas,
  type Action,
  type ActionTemplate,
  type JsonValue,
  type ObjectId,
  type SlideId,
  type WarningCode,
} from '@vnbobo/format';
import type { ShapeInfo, SlideContext } from '../context.ts';
import { procedureString } from '../vba/vba.ts';

/** Ambiente para expandir placeholders de templates (ver `ActionTemplate` no formato). */
export interface TemplateEnv {
  /** Capturas da regex (índice 0 = casamento inteiro; `$1` = `captures[1]`). */
  captures: readonly string[];
  shape: ShapeInfo;
  parent?: ShapeInfo;
  slide: SlideContext;
  /** Texto de um shape do mesmo slide pelo nome (para `$text(Nome)` / `$slide(text:Nome)`). */
  textOf(name: string): string | undefined;
  /** Número de slide (VBA) → SlideId. */
  slideIdByIndex(index: number): SlideId | null;
  /** ObjectId de um shape do mesmo slide pelo nome (`$id(Nome)`). */
  objectIdOf?(name: string): ObjectId | undefined;
  /** Destino do hyperlink nativo (`$target`), nas regras de pseudo-macro `jump:*`. */
  target?: string;
}

/** Falha de expansão: mensagem pt-BR + código de aviso sugerido. */
export interface TemplateFailure {
  error: string;
  code?: WarningCode;
}

export class TemplateError extends Error {
  override name = 'TemplateError';
  readonly code: WarningCode;
  constructor(message: string, code: WarningCode = 'action.badParameter') {
    super(message);
    this.code = code;
  }
}

const PLACEHOLDER_RE =
  /\$(?:(slide|text|id|num|vbaq|vba)\(([^()]*)\)|(shapeName|parentName|slideId|objectId|chapter|shapeText|target)(?![A-Za-z0-9_])|([1-9]))/g;

/** `$vba(Proc,N)`: literal N do procedimento no VBA do arquivo (ver cabeçalho). */
function vbaString(env: TemplateEnv, arg: string, fn: string): string {
  const m = /^\s*([\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)?)\s*,\s*(\d+)\s*$/u.exec(arg);
  if (!m) throw new TemplateError(`$${fn}(${arg}): use $${fn}(Procedimento,N)`);
  const vba = env.slide.file.vba;
  if (!vba) throw new TemplateError(`$${fn}(${arg}): o arquivo ${env.slide.file.source.file} não tem VBA legível`);
  const s = procedureString(vba, m[1] as string, Number(m[2]));
  if (s === undefined) throw new TemplateError(`$${fn}(${arg}): literal ${m[2]} de ${m[1]} não existe no VBA`);
  return s;
}

/** Literal de texto da linguagem de expressões (FORMATO §9: escapes \\ \" \n \t). */
function exprString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;
}
const NUM_EXACT_RE = /^\$num\(([^()]*)\)$/;

function capture(env: TemplateEnv, n: number): string {
  const c = env.captures[n];
  if (c === undefined) throw new TemplateError(`captura $${n} inexistente (a regra casou ${env.captures.length - 1})`);
  return c;
}

function textOrThrow(env: TemplateEnv, name: string): string {
  const t = env.textOf(name);
  if (t === undefined) throw new TemplateError(`shape "${name}" não existe no slide`);
  return t;
}

/** Número do VBA a partir do argumento de `$slide(...)`/`$num(...)`. */
function numberArg(env: TemplateEnv, arg: string, what: string): number {
  const a = arg.trim();
  let raw: string;
  if (/^[1-9]$/.test(a)) raw = capture(env, Number(a));
  else if (/^#-?\d+$/.test(a)) raw = a.slice(1);
  else if (a.startsWith('text:')) raw = textOrThrow(env, a.slice(5));
  else raw = a;
  const s = raw.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) throw new TemplateError(`${what}: "${raw}" não é número`);
  return Number(s);
}

function slideArg(env: TemplateEnv, arg: string): SlideId {
  const a = arg.trim();
  let n: number;
  const rel = /^([+-])(\d+)$/.exec(a);
  if (rel) n = env.slide.entry.index + (rel[1] === '+' ? 1 : -1) * Number(rel[2]);
  else n = numberArg(env, a, `$slide(${a})`);
  if (!Number.isInteger(n)) throw new TemplateError(`$slide(${a}): ${n} não é inteiro`);
  const id = env.slideIdByIndex(n);
  if (!id)
    throw new TemplateError(
      `slide ${n} não existe no arquivo do capítulo ${env.slide.file.chapter}`,
      'action.deadLink',
    );
  return id;
}

function substitute(s: string, env: TemplateEnv): JsonValue {
  const exact = NUM_EXACT_RE.exec(s);
  if (exact) return numberArg(env, exact[1] as string, `$num(${exact[1]})`);
  return s.replace(
    PLACEHOLDER_RE,
    (_m, fn: string | undefined, arg: string | undefined, name: string | undefined, cap) => {
      if (fn) {
        const a = arg ?? '';
        switch (fn) {
          case 'slide':
            return slideArg(env, a);
          case 'text':
            return textOrThrow(env, a);
          case 'id': {
            const id = env.objectIdOf?.(a);
            if (!id) throw new TemplateError(`$id(${a}): shape "${a}" não existe no slide`);
            return id;
          }
          case 'vba':
            return vbaString(env, a, fn).replace(/\{/g, '{{').replace(/\}/g, '}}');
          case 'vbaq':
            return exprString(vbaString(env, a, fn));
          default:
            return String(numberArg(env, a, `$num(${a})`));
        }
      }
      switch (name) {
        case 'shapeName':
          return env.shape.name;
        case 'parentName':
          if (!env.parent) throw new TemplateError('$parentName: o shape não está num grupo');
          return env.parent.name;
        case 'slideId':
          return env.slide.slideId;
        case 'objectId':
          return env.shape.objectId;
        case 'chapter':
          return env.slide.file.chapter;
        case 'shapeText':
          return env.shape.text;
        case 'target':
          if (env.target === undefined) throw new TemplateError('$target só vale em regras de link nativo (jump:*)');
          return env.target;
        default:
          return capture(env, Number(cap));
      }
    },
  );
}

function substituteDeep(v: JsonValue, env: TemplateEnv): JsonValue {
  if (typeof v === 'string') return substitute(v, env);
  if (Array.isArray(v)) return v.map((x) => substituteDeep(x, env));
  if (v !== null && typeof v === 'object') {
    const out: Record<string, JsonValue> = {};
    for (const [k, x] of Object.entries(v)) out[k] = substituteDeep(x, env);
    return out;
  }
  return v;
}

/** Substitui os placeholders num JSON qualquer (ex. `params` de módulo). Lança `TemplateError`. */
export function expandJson<T extends JsonValue>(v: T, env: TemplateEnv): JsonValue {
  return substituteDeep(v, env);
}

/** Substitui os placeholders numa string solta (identidade, `enabledWhen`…). Lança `TemplateError`. */
export function expandTemplateString(s: string, env: TemplateEnv): string {
  const v = substitute(s, env);
  return typeof v === 'string' ? v : String(v);
}

/** Expande um template; erro de resolução → `{ error }` (o chamador gera `unsupported`). */
export function expandTemplate(tpl: ActionTemplate, env: TemplateEnv): Action | TemplateFailure {
  let out: JsonValue;
  try {
    out = substituteDeep(tpl, env);
  } catch (e) {
    if (e instanceof TemplateError) return { error: e.message, code: e.code };
    throw e;
  }
  const r = runValidator(schemas.actionV, out);
  if (!r.ok)
    return { error: `ação inválida após expansão: ${r.errors.map((i) => `${i.path}: ${i.message}`).join('; ')}` };
  return r.value;
}

export function isTemplateFailure(x: Action | TemplateFailure): x is TemplateFailure {
  return 'error' in x && !('do' in x);
}
