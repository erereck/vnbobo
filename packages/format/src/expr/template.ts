/**
 * Textos com interpolação (`TemplateString`): `"{money} C"`, `"Olá, {nome}!"`.
 * `{{` → `{` e `}}` → `}` literais.
 */
import { ExprSyntaxError, type ExprAst } from './ast.ts';
import { evaluateAst, formatValue, type EvalContext } from './eval.ts';
import { parseExpr } from './parser.ts';

export type TemplatePart = { text: string } | { expr: ExprAst; source: string };

export function parseTemplate(src: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let buf = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i] as string;
    if (c === '{' && src[i + 1] === '{') {
      buf += '{';
      i += 2;
      continue;
    }
    if (c === '}' && src[i + 1] === '}') {
      buf += '}';
      i += 2;
      continue;
    }
    if (c === '}') throw new ExprSyntaxError('"}" sem "{" (use "}}" para chave literal)', src, i);
    if (c === '{') {
      const end = src.indexOf('}', i + 1);
      if (end < 0) throw new ExprSyntaxError('"{" sem fechamento', src, i);
      if (buf) {
        parts.push({ text: buf });
        buf = '';
      }
      const source = src.slice(i + 1, end);
      parts.push({ expr: parseExpr(source), source });
      i = end + 1;
      continue;
    }
    buf += c;
    i++;
  }
  if (buf) parts.push({ text: buf });
  return parts;
}

export function renderTemplate(parts: readonly TemplatePart[], ctx: EvalContext): string {
  return parts.map((p) => ('text' in p ? p.text : formatValue(evaluateAst(p.expr, ctx)))).join('');
}

/** Analisa e avalia de uma vez. */
export function interpolate(src: string, ctx: EvalContext): string {
  return renderTemplate(parseTemplate(src), ctx);
}
