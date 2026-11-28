/**
 * Linguagem de expressões do VNbobo — pequena, segura (sem `eval`/`Function`),
 * determinística e com a MESMA gramática para:
 *  - condições e valores de ações (`when`, `if.cond`, `setVar.value`, `visibleWhen`…);
 *  - interpolação de textos (`"{money} C"`);
 *  - fórmulas de animação do PowerPoint (`#ppt_x-#ppt_w/2`, `$`, `sin(6.28*$)`).
 *
 * GRAMÁTICA (EBNF; espaços em branco ignorados)
 *
 *   expr     := ternary
 *   ternary  := or ( "?" expr ":" expr )?
 *   or       := and ( ("||" | "or") and )*
 *   and      := not ( ("&&" | "and") not )*
 *   not      := ("!" | "not") not | cmp
 *   cmp      := add ( ("==" | "!=" | "<" | "<=" | ">" | ">=") add )?      -- não associativo
 *   add      := mul ( ("+" | "-") mul )*
 *   mul      := unary ( ("*" | "/" | "%") unary )*
 *   unary    := ("-" | "+") unary | pow
 *   pow      := primary ( "^" unary )?                                   -- associativo à direita
 *   primary  := NUMBER | STRING | "true" | "false" | "null"
 *             | "[" ( expr ( "," expr )* )? "]"
 *             | IDENT ( "(" ( expr ( "," expr )* )? ")" )?
 *             | "(" expr ")"
 *   IDENT    := "#"? [A-Za-z_][A-Za-z0-9_]*  |  "$"        -- o "#" inicial é descartado pelo parser
 *
 * `#` nas fórmulas de ANIMAÇÃO (contexto `anim`, normativo desde o fim da onda 1):
 * `#ppt_x/y/w/h` = geometria BASE do alvo; `ppt_x/y/w/h` SEM `#` = valor ATUAL do próprio canal
 * (o de baixo no sanduíche de animações), base nos outros canais (FORMATO §9; `timeline.ts`).
 * Como o parser descarta o `#`, quem avalia (núcleo do runtime) distingue as duas formas no
 * TEXTO antes de compilar. Nos outros contextos o `#` não muda nada.
 *   NUMBER   := [0-9]+ ("." [0-9]+)? ([eE] [+-]? [0-9]+)?  |  "." [0-9]+ …
 *   STRING   := '"' … '"' | "'" … "'"   (escapes: \\ \" \' \n \t)
 *
 * Palavras reservadas: true false null and or not pi e.
 * Valores: número, string, booleano, null, lista. Sem coerção implícita entre tipos
 * (exceto `+` com string = concatenação). Ver `eval.ts` para as regras e as funções.
 */

export type BinaryOp = '+' | '-' | '*' | '/' | '%' | '^' | '==' | '!=' | '<' | '<=' | '>' | '>=';
export type UnaryOp = '-' | '+' | '!';

export type ExprAst =
  | { k: 'num'; v: number; pos: number }
  | { k: 'str'; v: string; pos: number }
  | { k: 'bool'; v: boolean; pos: number }
  | { k: 'null'; pos: number }
  | { k: 'list'; items: ExprAst[]; pos: number }
  | { k: 'id'; name: string; pos: number }
  | { k: 'call'; name: string; args: ExprAst[]; pos: number }
  | { k: 'un'; op: UnaryOp; arg: ExprAst; pos: number }
  | { k: 'bin'; op: BinaryOp; l: ExprAst; r: ExprAst; pos: number }
  | { k: 'and'; l: ExprAst; r: ExprAst; pos: number }
  | { k: 'or'; l: ExprAst; r: ExprAst; pos: number }
  | { k: 'cond'; c: ExprAst; t: ExprAst; f: ExprAst; pos: number };

/** Valor da linguagem. Listas são imutáveis do ponto de vista das expressões. */
export type ExprValue = number | string | boolean | null | readonly ExprValue[];

export const RESERVED_WORDS = ['true', 'false', 'null', 'and', 'or', 'not', 'pi', 'e'] as const;

/** Limites de segurança. */
export const EXPR_LIMITS = {
  maxSourceLength: 4000,
  maxDepth: 64,
  maxListLength: 10_000,
  maxStringLength: 100_000,
} as const;

export class ExprSyntaxError extends Error {
  override readonly name = 'ExprSyntaxError';
  readonly pos: number;
  readonly source: string;
  constructor(message: string, source: string, pos: number) {
    super(`${message} (posição ${pos} em "${source}")`);
    this.pos = pos;
    this.source = source;
  }
}

export class ExprEvalError extends Error {
  override readonly name = 'ExprEvalError';
}
