/**
 * Analisador léxico + sintático (descendente recursivo) da linguagem de expressões.
 * Gramática em `ast.ts`.
 */
import { EXPR_LIMITS, ExprSyntaxError, type BinaryOp, type ExprAst } from './ast.ts';

type TokKind = 'num' | 'str' | 'id' | 'op' | 'eof';
interface Tok {
  kind: TokKind;
  /** Para `op`: o operador; `id`: nome (sem `#`); `str`: conteúdo; `num`: texto. */
  text: string;
  num?: number;
  pos: number;
}

const OPERATORS = [
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '<',
  '>',
  '!',
  '?',
  ':',
  '(',
  ')',
  '[',
  ']',
  ',',
];

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= '0' && c <= '9';
}
function isIdStart(c: string | undefined): boolean {
  return c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_');
}
function isIdPart(c: string | undefined): boolean {
  return isIdStart(c) || isDigit(c);
}

export function tokenizeExpr(src: string): Tok[] {
  if (src.length > EXPR_LIMITS.maxSourceLength) {
    throw new ExprSyntaxError('Expressão longa demais', src.slice(0, 40) + '…', 0);
  }
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i] as string;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    const start = i;
    // números
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1]))) {
      while (isDigit(src[i])) i++;
      if (src[i] === '.') {
        i++;
        while (isDigit(src[i])) i++;
      }
      if (src[i] === 'e' || src[i] === 'E') {
        const save = i;
        i++;
        if (src[i] === '+' || src[i] === '-') i++;
        if (!isDigit(src[i])) i = save;
        else while (isDigit(src[i])) i++;
      }
      const text = src.slice(start, i);
      toks.push({ kind: 'num', text, num: Number(text), pos: start });
      continue;
    }
    // strings
    if (c === '"' || c === "'") {
      i++;
      let out = '';
      for (;;) {
        const d = src[i];
        if (d === undefined) throw new ExprSyntaxError('String sem fechamento', src, start);
        if (d === c) {
          i++;
          break;
        }
        if (d === '\\') {
          const e = src[i + 1];
          if (e === 'n') out += '\n';
          else if (e === 't') out += '\t';
          else if (e === '\\' || e === '"' || e === "'") out += e;
          else throw new ExprSyntaxError('Escape inválido', src, i);
          i += 2;
          continue;
        }
        out += d;
        i++;
      }
      toks.push({ kind: 'str', text: out, pos: start });
      continue;
    }
    // identificadores (com # opcional) e $
    if (c === '$') {
      toks.push({ kind: 'id', text: '$', pos: start });
      i++;
      continue;
    }
    if (c === '#' || isIdStart(c)) {
      if (c === '#') {
        i++;
        if (!isIdStart(src[i])) throw new ExprSyntaxError('Esperado nome depois de "#"', src, start);
      }
      const nameStart = i;
      while (isIdPart(src[i])) i++;
      toks.push({ kind: 'id', text: src.slice(nameStart, i), pos: start });
      continue;
    }
    const op = OPERATORS.find((o) => src.startsWith(o, i));
    if (op) {
      toks.push({ kind: 'op', text: op, pos: start });
      i += op.length;
      continue;
    }
    if (c === '=') throw new ExprSyntaxError('Use "==" para comparar', src, start);
    throw new ExprSyntaxError(`Caractere inesperado "${c}"`, src, start);
  }
  toks.push({ kind: 'eof', text: '', pos: src.length });
  return toks;
}

class Parser {
  private i = 0;
  private depth = 0;
  private readonly toks: Tok[];
  private readonly src: string;
  constructor(src: string) {
    this.src = src;
    this.toks = tokenizeExpr(src);
  }

  private peek(): Tok {
    return this.toks[this.i] as Tok;
  }
  private next(): Tok {
    return this.toks[this.i++] as Tok;
  }
  private isOp(text: string): boolean {
    const t = this.peek();
    return t.kind === 'op' && t.text === text;
  }
  private isWord(word: string): boolean {
    const t = this.peek();
    return t.kind === 'id' && t.text === word;
  }
  private expectOp(text: string): void {
    if (!this.isOp(text)) this.fail(`Esperado "${text}"`);
    this.i++;
  }
  private fail(msg: string, pos = this.peek().pos): never {
    throw new ExprSyntaxError(msg, this.src, pos);
  }
  private enter(): void {
    if (++this.depth > EXPR_LIMITS.maxDepth) this.fail('Expressão aninhada demais');
  }
  private leave(): void {
    this.depth--;
  }

  parse(): ExprAst {
    if (this.peek().kind === 'eof') this.fail('Expressão vazia');
    const e = this.expr();
    if (this.peek().kind !== 'eof') this.fail('Sobrou texto depois da expressão');
    return e;
  }

  private expr(): ExprAst {
    this.enter();
    const e = this.ternary();
    this.leave();
    return e;
  }

  private ternary(): ExprAst {
    const c = this.or();
    if (this.isOp('?')) {
      const pos = this.next().pos;
      const t = this.expr();
      this.expectOp(':');
      const f = this.expr();
      return { k: 'cond', c, t, f, pos };
    }
    return c;
  }

  private or(): ExprAst {
    let l = this.and();
    while (this.isOp('||') || this.isWord('or')) {
      const pos = this.next().pos;
      l = { k: 'or', l, r: this.and(), pos };
    }
    return l;
  }

  private and(): ExprAst {
    let l = this.not();
    while (this.isOp('&&') || this.isWord('and')) {
      const pos = this.next().pos;
      l = { k: 'and', l, r: this.not(), pos };
    }
    return l;
  }

  private not(): ExprAst {
    if (this.isOp('!') || this.isWord('not')) {
      const pos = this.next().pos;
      this.enter();
      const arg = this.not();
      this.leave();
      return { k: 'un', op: '!', arg, pos };
    }
    return this.cmp();
  }

  private cmp(): ExprAst {
    const l = this.add();
    const t = this.peek();
    if (t.kind === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(t.text)) {
      this.i++;
      const r = this.add();
      const after = this.peek();
      if (after.kind === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(after.text)) {
        this.fail('Comparações encadeadas não são permitidas; use "and"');
      }
      return { k: 'bin', op: t.text as BinaryOp, l, r, pos: t.pos };
    }
    return l;
  }

  private add(): ExprAst {
    let l = this.mul();
    while (this.isOp('+') || this.isOp('-')) {
      const t = this.next();
      l = { k: 'bin', op: t.text as BinaryOp, l, r: this.mul(), pos: t.pos };
    }
    return l;
  }

  private mul(): ExprAst {
    let l = this.unary();
    while (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
      const t = this.next();
      l = { k: 'bin', op: t.text as BinaryOp, l, r: this.unary(), pos: t.pos };
    }
    return l;
  }

  private unary(): ExprAst {
    if (this.isOp('-') || this.isOp('+')) {
      const t = this.next();
      this.enter();
      const arg = this.unary();
      this.leave();
      // dobra constantes: -2 vira número literal
      if (arg.k === 'num') return { k: 'num', v: t.text === '-' ? -arg.v : arg.v, pos: t.pos };
      return { k: 'un', op: t.text as '-' | '+', arg, pos: t.pos };
    }
    return this.pow();
  }

  private pow(): ExprAst {
    const base = this.primary();
    if (this.isOp('^')) {
      const t = this.next();
      this.enter();
      const exp = this.unary();
      this.leave();
      return { k: 'bin', op: '^', l: base, r: exp, pos: t.pos };
    }
    return base;
  }

  private args(close: string): ExprAst[] {
    const out: ExprAst[] = [];
    if (this.isOp(close)) {
      this.i++;
      return out;
    }
    for (;;) {
      out.push(this.expr());
      if (this.isOp(',')) {
        this.i++;
        continue;
      }
      this.expectOp(close);
      return out;
    }
  }

  private primary(): ExprAst {
    const t = this.next();
    switch (t.kind) {
      case 'num':
        if (!Number.isFinite(t.num)) this.fail('Número inválido', t.pos);
        return { k: 'num', v: t.num as number, pos: t.pos };
      case 'str':
        return { k: 'str', v: t.text, pos: t.pos };
      case 'id': {
        if (t.text === 'true' || t.text === 'false') return { k: 'bool', v: t.text === 'true', pos: t.pos };
        if (t.text === 'null') return { k: 'null', pos: t.pos };
        if (t.text === 'and' || t.text === 'or' || t.text === 'not') this.fail(`"${t.text}" fora de lugar`, t.pos);
        if (this.isOp('(')) {
          this.i++;
          this.enter();
          const args = this.args(')');
          this.leave();
          return { k: 'call', name: t.text, args, pos: t.pos };
        }
        return { k: 'id', name: t.text, pos: t.pos };
      }
      case 'op':
        if (t.text === '(') {
          const e = this.expr();
          this.expectOp(')');
          return e;
        }
        if (t.text === '[') {
          this.enter();
          const items = this.args(']');
          this.leave();
          return { k: 'list', items, pos: t.pos };
        }
        return this.fail(`Operador inesperado "${t.text}"`, t.pos);
      case 'eof':
        return this.fail('Fim inesperado da expressão', t.pos);
    }
  }
}

/** Analisa; lança `ExprSyntaxError` com a posição do problema. */
export function parseExpr(src: string): ExprAst {
  return new Parser(src).parse();
}

export type ParseResult = { ok: true; ast: ExprAst } | { ok: false; error: ExprSyntaxError };

/** Versão que não lança (para validadores/editor). */
export function tryParseExpr(src: string): ParseResult {
  try {
    return { ok: true, ast: parseExpr(src) };
  } catch (e) {
    if (e instanceof ExprSyntaxError) return { ok: false, error: e };
    throw e;
  }
}

/** Nomes livres (variáveis) usados pela expressão. Útil para o editor e o verificador. */
export function freeIdentifiers(ast: ExprAst): string[] {
  const out = new Set<string>();
  const walk = (n: ExprAst): void => {
    switch (n.k) {
      case 'id':
        if (n.name !== 'pi' && n.name !== 'e') out.add(n.name);
        return;
      case 'list':
        n.items.forEach(walk);
        return;
      case 'call':
        n.args.forEach(walk);
        return;
      case 'un':
        walk(n.arg);
        return;
      case 'bin':
      case 'and':
      case 'or':
        walk(n.l);
        walk(n.r);
        return;
      case 'cond':
        walk(n.c);
        walk(n.t);
        walk(n.f);
        return;
      default:
        return;
    }
  };
  walk(ast);
  return [...out];
}

/** Funções chamadas pela expressão. */
export function calledFunctions(ast: ExprAst): string[] {
  const out = new Set<string>();
  const walk = (n: ExprAst): void => {
    if (n.k === 'call') {
      out.add(n.name);
      n.args.forEach(walk);
    } else if (n.k === 'list') n.items.forEach(walk);
    else if (n.k === 'un') walk(n.arg);
    else if (n.k === 'bin' || n.k === 'and' || n.k === 'or') {
      walk(n.l);
      walk(n.r);
    } else if (n.k === 'cond') {
      walk(n.c);
      walk(n.t);
      walk(n.f);
    }
  };
  walk(ast);
  return [...out];
}
