/**
 * Leitura de VALORES do XML de animação/transição (puro; sem contexto de slide). Usado por
 * `timeline.ts` e `transition.ts`; testado isoladamente em `test/timing-convert.test.ts`.
 *
 * Unidades OOXML convertidas aqui:
 * - tempos (`ST_TLTime`): ms ou `indefinite`;
 * - `repeatCount` em MILÉSIMOS (`2000` = 2 vezes) ou `indefinite`;
 * - percentuais (`accel`, `decel`, `spd`, `tmPct`, `tav@tm`, pontos de `animScale`): 100 000 = 1;
 * - ângulos (`animRot`, `rAng`): 1/60 000 de grau.
 *
 * Dono: agente IMPORTER-TIMING.
 */
import { OOXML_ANGLE_PER_DEG, OOXML_PERCENT, type AnimValue, type TimeFilter } from '@vnbobo/format';
import { NS, attr, child, children, elements, type XElement } from '../pkg/xml.ts';

/** Fator de `repeatCount` (o OOXML grava a contagem em milésimos). */
export const OOXML_REPEAT_PER_COUNT = 1000;

/** Número OOXML (inteiro ou real); `undefined` se ausente/vazio/inválido. */
export function parseNumber(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const s = v.trim();
  if (s === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** `ST_TLTime`: ms (número) ou `indefinite`; `undefined` se ausente/inválido. */
export function parseTime(v: string | undefined): number | 'indefinite' | undefined {
  if (v === 'indefinite') return 'indefinite';
  return parseNumber(v);
}

/** `repeatCount` (milésimos) → contagem de repetições, ou `indefinite`. */
export function parseRepeat(v: string | undefined): number | 'indefinite' | undefined {
  const t = parseTime(v);
  return typeof t === 'number' ? t / OOXML_REPEAT_PER_COUNT : t;
}

/** Percentual OOXML (100 000 = 1) → fração. */
export function parsePercent(v: string | undefined): number | undefined {
  const n = parseNumber(v);
  return n === undefined ? undefined : n / OOXML_PERCENT;
}

/** Ângulo OOXML (1/60 000 de grau) → graus. */
export function parseAngle(v: string | undefined): number | undefined {
  const n = parseNumber(v);
  return n === undefined ? undefined : n / OOXML_ANGLE_PER_DEG;
}

/** Tolerância numérica ao conferir faixas 0..1 (arredondamentos do PowerPoint). */
const EPS = 1e-9;

/**
 * `cTn@tmFilter` → pares [tempo, progresso]. Formato do PowerPoint: `"t,p; t,p; …"`, com
 * espaços livres e números com ponto inicial (`.2`). Regras do formato (`TimeFilter`): ≥ 2 pares,
 * valores em 0..1, tempos estritamente crescentes, de 0 a 1. Inválido → `{ error }` (quem chama
 * avisa; nada é descartado em silêncio).
 */
export function parseTimeFilter(src: string): { filter: TimeFilter } | { error: string } {
  const pairs: [number, number][] = [];
  for (const seg of src.split(';')) {
    if (seg.trim() === '') continue;
    const parts = seg.split(',').map((s) => s.trim());
    const t = parseNumber(parts[0]);
    const p = parseNumber(parts[1]);
    if (parts.length !== 2 || t === undefined || p === undefined) return { error: `par inválido "${seg.trim()}"` };
    pairs.push([clampUnit(t), clampUnit(p)]);
  }
  if (pairs.length < 2) return { error: 'menos de 2 pares' };
  for (const [i, [t, p]] of pairs.entries()) {
    if (t < 0 || t > 1 || p < 0 || p > 1) return { error: `par ${i} fora de 0..1` };
    const prev = pairs[i - 1];
    if (prev && t <= prev[0]) return { error: `tempos não crescentes no par ${i}` };
  }
  if ((pairs[0] as [number, number])[0] !== 0 || (pairs[pairs.length - 1] as [number, number])[0] !== 1)
    return { error: 'não começa em t=0 ou não termina em t=1' };
  return { filter: pairs };
}

/** Encosta em 0/1 valores que passam por erro de arredondamento (±1e-9). */
function clampUnit(n: number): number {
  if (n < 0 && n > -EPS) return 0;
  if (n > 1 && n < 1 + EPS) return 1;
  return n;
}

/** Número (com expoente e ponto inicial) ou comando de uma letra. */
const PATH_TOKEN = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[A-Za-z]/g;
const PATH_NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
/** Comandos aceitos pelo formato (`AnimMotionBehavior.path`). */
const PATH_COMMANDS = new Set(['M', 'L', 'C', 'Z', 'm', 'l', 'c', 'z']);
/** Argumentos por comando (o PowerPoint grava sempre coordenadas absolutas em pares). */
const PATH_ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, C: 6, Z: 0 };

/**
 * Caminho de movimento do PowerPoint (`animMotion@path`, frações do slide relativas à posição
 * original) → caminho do formato. Remove SÓ o terminador `E` final ISOLADO (um comando de uma
 * letra no fim); o `E` de expoente (`1.66667E-6`) faz parte do número e é preservado com o texto
 * original. Comandos fora de M/L/C/Z, `E` no meio do caminho, aridade errada ou lixo → `{ error }`.
 */
export function normalizeMotionPath(src: string): { path: string } | { error: string } {
  const tokens = src.match(PATH_TOKEN) ?? [];
  const leftover = src.replace(PATH_TOKEN, '').replace(/[\s,]+/g, '');
  if (leftover) return { error: `caracteres inesperados no caminho: "${leftover.slice(0, 20)}"` };
  while (tokens.length && (tokens[tokens.length - 1] === 'E' || tokens[tokens.length - 1] === 'e')) tokens.pop();
  let cmd = '';
  let args = 0;
  const closeCommand = (): string | null => {
    const arity = PATH_ARITY[cmd.toUpperCase()];
    if (cmd && arity !== undefined && (arity === 0 ? args !== 0 : args === 0 || args % arity !== 0))
      return `comando ${cmd} com ${args} número(s)`;
    return null;
  };
  for (const tok of tokens) {
    if (PATH_NUMBER.test(tok)) {
      if (!cmd) return { error: 'número antes do primeiro comando' };
      args++;
      continue;
    }
    const err = closeCommand();
    if (err) return { error: err };
    if (tok === 'E' || tok === 'e') return { error: 'terminador E no meio do caminho' };
    if (!PATH_COMMANDS.has(tok)) return { error: `comando não suportado: ${tok}` };
    cmd = tok;
    args = 0;
  }
  const err = closeCommand();
  if (err) return { error: err };
  if (!tokens.length) return { error: 'caminho vazio' };
  if (tokens[0]?.toUpperCase() !== 'M') return { error: 'o caminho não começa com M' };
  return { path: tokens.join(' ') };
}

/** Literal numérico puro (`"0.5"`, `"-1"`, `".3"`, `"1E-6"`). */
const NUMERIC_LITERAL = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*$/;

/**
 * Valor de `p:anim@from/to/by` (texto no XML). Em atributo NUMÉRICO, literal → número e o resto
 * fica como EXPRESSÃO (string preservada: `#ppt_x-#ppt_w/2`). Com `valueType="str"` fica texto.
 */
export function animAttrValue(v: string, valueType: string | undefined): AnimValue {
  if (valueType !== 'str' && NUMERIC_LITERAL.test(v)) return Number(v);
  return v;
}

/**
 * `p:val` / `p:to` (`CT_TLAnimVariant`) → valor. `strVal` fica TEXTO (em atributo numérico é
 * expressão — preservada exatamente, inclusive `.3` sem zero); `fltVal`/`intVal` → número;
 * `boolVal` → booleano; `clrVal` (cor) → `{ error }` (sem campo no formato).
 */
export function parseAnimVariant(el: XElement | undefined): { value: AnimValue } | { error: string } {
  const v = el ? elements(el)[0] : undefined;
  if (!v || v.uri !== NS.p) return { error: 'valor ausente' };
  const raw = attr(v, 'val');
  switch (v.local) {
    case 'strVal':
      return { value: raw ?? '' };
    case 'fltVal':
    case 'intVal': {
      const n = parseNumber(raw);
      return n === undefined ? { error: `número inválido "${raw ?? ''}"` } : { value: n };
    }
    case 'boolVal':
      return { value: raw === '1' || raw === 'true' || raw === 'on' };
    case 'clrVal':
      return { error: 'valor de cor (clrVal) sem suporte' };
    default:
      return { error: `valor desconhecido (${v.local})` };
  }
}

/** `CT_TLPoint` (`x`/`y` em percentual OOXML) → par de frações. */
export function parsePoint(el: XElement | undefined): [number, number] | undefined {
  if (!el) return undefined;
  const x = parsePercent(attr(el, 'x'));
  const y = parsePercent(attr(el, 'y'));
  return x === undefined || y === undefined ? undefined : [x, y];
}

/** Atraso de um nó: o 1º `p:cond` do `stCondLst` (sem condição = 0). */
export interface NodeStart {
  /** ms (numérico) — 0 quando ausente ou não numérico. */
  delay: number;
  /** Evento da condição (`onBegin`, `onEnd`, `onClick`…), se houver. */
  evt?: string;
  /** A condição era `indefinite` (espera um gatilho). */
  indefinite: boolean;
}

/** Lê o início de um `p:cTn` pela 1ª condição de `stCondLst`. */
export function nodeStart(ctn: XElement | undefined): NodeStart {
  const cond = children(child(ctn, NS.p, 'stCondLst'), NS.p, 'cond')[0];
  if (!cond) return { delay: 0, indefinite: false };
  const t = parseTime(attr(cond, 'delay'));
  const evt = attr(cond, 'evt');
  return { delay: typeof t === 'number' ? t : 0, indefinite: t === 'indefinite', ...(evt ? { evt } : {}) };
}
