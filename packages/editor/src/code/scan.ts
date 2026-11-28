/**
 * Leitor LEVE de JavaScript/TypeScript para o Editor de Scripts (dono: L10): fichas (nomes, pontuação, textos entre
 * aspas com o VALOR, números) sem comentários nem o miolo de textos/modelos — o bastante para os lints pt-BR
 * (`lint.ts`), a lista de exportações e resultados para a L06 (`exports.ts`) e o autocompletar (`complete.ts`), sem
 * carregar um analisador de verdade no JS principal do editor (o CodeMirror e o `@lezer` ficam no bloco preguiçoso).
 *
 * Não é um analisador completo (expressões regulares são reconhecidas pela ficha anterior — a heurística de sempre);
 * erro de SINTAXE é do TypeScript (no servidor local) ou do `stripTypeScriptTypes` (pacote portátil). Puro.
 */

export type TokenKind = 'name' | 'punct' | 'string' | 'template' | 'number' | 'regex';

export interface Token {
  readonly kind: TokenKind;
  /** Texto da ficha (para `string`, com as aspas). */
  readonly text: string;
  /** Valor de um texto entre aspas simples/duplas (sem escapes complexos) ou de um modelo sem `${}`. */
  readonly value?: string;
  /** Posição (índice no texto). */
  readonly from: number;
  readonly to: number;
}

const ID_START = /[A-Za-z_$À-￿]/;
const ID_PART = /[A-Za-z0-9_$À-￿]/;
/** Fichas depois das quais uma `/` começa uma expressão regular (e não é divisão). */
const REGEX_AFTER = new Set([
  '(',
  ',',
  '=',
  ':',
  '[',
  '!',
  '&',
  '|',
  '?',
  '{',
  '}',
  ';',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
  '~',
  '^',
  '=>',
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'await',
  'yield',
]);
const PUNCT3 = ['===', '!==', '**=', '...', '<<=', '>>=', '>>>', '&&=', '||=', '??='];
const PUNCT2 = [
  '=>',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '**',
  '<<',
  '>>',
];

/** Lê as fichas do texto (comentários pulados). Nunca lança: texto quebrado vira fichas até o fim. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const n = text.length;
  let i = 0;
  /** Pilha dos modelos abertos: quantas chaves `{` dentro do `${` atual. */
  const templates: number[] = [];
  const lastSignificant = (): Token | undefined => out[out.length - 1];

  const readTemplate = (start: number): void => {
    // `i` está logo depois de uma crase ou de um `}` que fecha `${`
    let raw = '';
    let simple = true;
    while (i < n) {
      const c = text[i]!;
      if (c === '\\') {
        raw += text.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (c === '`') {
        i++;
        out.push({
          kind: 'template',
          text: text.slice(start, i),
          ...(simple ? { value: raw } : {}),
          from: start,
          to: i,
        });
        return;
      }
      if (c === '$' && text[i + 1] === '{') {
        i += 2;
        simple = false;
        out.push({ kind: 'template', text: text.slice(start, i), from: start, to: i });
        templates.push(0);
        return;
      }
      raw += c;
      i++;
    }
    out.push({ kind: 'template', text: text.slice(start, i), from: start, to: i });
  };

  while (i < n) {
    const c = text[i]!;
    // espaços
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v' || c === ' ') {
      i++;
      continue;
    }
    // comentários
    if (c === '/' && text[i + 1] === '/') {
      const e = text.indexOf('\n', i);
      i = e < 0 ? n : e;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    const start = i;
    // textos
    if (c === "'" || c === '"') {
      let value = '';
      i++;
      while (i < n && text[i] !== c && text[i] !== '\n') {
        if (text[i] === '\\') {
          const nx = text[i + 1] ?? '';
          value += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx;
          i += 2;
        } else value += text[i++];
      }
      if (text[i] === c) i++;
      out.push({ kind: 'string', text: text.slice(start, i), value, from: start, to: i });
      continue;
    }
    if (c === '`') {
      i++;
      readTemplate(start);
      continue;
    }
    if (c === '}' && templates.length && templates[templates.length - 1] === 0) {
      templates.pop();
      i++;
      readTemplate(start);
      continue;
    }
    // nomes
    if (ID_START.test(c)) {
      i++;
      while (i < n && ID_PART.test(text[i]!)) i++;
      out.push({ kind: 'name', text: text.slice(start, i), from: start, to: i });
      continue;
    }
    // números
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] ?? ''))) {
      i++;
      while (i < n && /[0-9A-Za-z_.]/.test(text[i]!)) i++;
      out.push({ kind: 'number', text: text.slice(start, i), from: start, to: i });
      continue;
    }
    // expressão regular (pela ficha anterior)
    if (c === '/') {
      const prev = lastSignificant();
      const regexOk =
        !prev ||
        (prev.kind === 'punct' && REGEX_AFTER.has(prev.text)) ||
        (prev.kind === 'name' && REGEX_AFTER.has(prev.text));
      if (regexOk) {
        i++;
        let inClass = false;
        while (i < n && text[i] !== '\n') {
          const d = text[i]!;
          if (d === '\\') {
            i += 2;
            continue;
          }
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) break;
          i++;
        }
        i++;
        while (i < n && /[a-z]/i.test(text[i]!)) i++;
        out.push({ kind: 'regex', text: text.slice(start, i), from: start, to: i });
        continue;
      }
    }
    // pontuação
    const three = text.slice(i, i + 3);
    const two = text.slice(i, i + 2);
    const p = PUNCT3.includes(three) ? three : PUNCT2.includes(two) ? two : c;
    i += p.length;
    if (templates.length) {
      if (p === '{') templates[templates.length - 1]!++;
      else if (p === '}') templates[templates.length - 1]!--;
    }
    out.push({ kind: 'punct', text: p, from: start, to: i });
  }
  return out;
}

/** Linha e coluna (1-based) de um índice do texto. */
export function lineCol(text: string, index: number): { line: number; column: number } {
  let line = 1;
  let last = -1;
  const end = Math.min(index, text.length);
  for (let i = 0; i < end; i++)
    if (text.charCodeAt(i) === 10) {
      line++;
      last = i;
    }
  return { line, column: end - last };
}

/** Índice do texto de uma linha/coluna (1-based). */
export function indexOf(text: string, line: number, column: number): number {
  let i = 0;
  for (let l = 1; l < line; l++) {
    const e = text.indexOf('\n', i);
    if (e < 0) return text.length;
    i = e + 1;
  }
  return Math.min(text.length, i + Math.max(0, column - 1));
}

/** Índice da ficha que fecha o parêntese/colchete/chave aberto em `open` (ou o fim). */
export function matching(tokens: readonly Token[], open: number): number {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' };
  const o = tokens[open]?.text ?? '';
  const c = pairs[o];
  if (!c) return open;
  let depth = 0;
  for (let k = open; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.kind !== 'punct') continue;
    if (t.text === o) depth++;
    else if (t.text === c && --depth === 0) return k;
  }
  return tokens.length - 1;
}

/** Os trechos (índices de fichas) separados por vírgula no nível de cima, entre `open` e o fechamento. */
export function splitArgs(tokens: readonly Token[], open: number): { from: number; to: number }[] {
  const close = matching(tokens, open);
  const parts: { from: number; to: number }[] = [];
  let depth = 0;
  let start = open + 1;
  for (let k = open + 1; k < close; k++) {
    const t = tokens[k]!;
    if (t.kind === 'punct') {
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
      // `<…>` de tipo genérico (a seta `=>` é UMA ficha: o `>` dela não fecha nada)
      else if (t.text === '<') depth++;
      else if (t.text === '>' && depth > 0) depth--;
      else if (t.text === ',' && depth === 0) {
        if (k > start) parts.push({ from: start, to: k });
        start = k + 1;
      }
    }
  }
  if (close > start) parts.push({ from: start, to: close });
  return parts;
}
