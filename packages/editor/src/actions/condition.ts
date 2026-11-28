/**
 * Construtor de CONDIÇÕES do "Quando…" e do "Se…" (dono: E11 — docs/EDITOR.md §11.2): variável ·
 * operador · valor, "visitou o slide…" e "tem o item…" geram o TEXTO da expressão; a caixa de
 * expressão livre fica ao lado. O texto é validado com `checkExpr` (contexto `game`) e com as
 * variáveis declaradas — erros ficam vermelhos ANTES de gravar. Puro (sem DOM).
 */
import {
  checkExpr,
  parseTemplate,
  tryParseExpr,
  type ExprAst,
  type SlideId,
  type TemplatePart,
  type VariableDef,
} from '@vnbobo/format';
import { variableComparisons, type ExprLiteral } from '@vnbobo/verify';
import { parseNumber } from '../data/model.ts';

export type ConditionOp = '==' | '!=' | '<' | '<=' | '>' | '>=';

export const CONDITION_OPS: readonly { value: ConditionOp; label: string }[] = [
  { value: '==', label: 'é igual a' },
  { value: '!=', label: 'é diferente de' },
  { value: '>=', label: 'é pelo menos' },
  { value: '>', label: 'é maior que' },
  { value: '<=', label: 'é no máximo' },
  { value: '<', label: 'é menor que' },
];

/** Forma da condição no construtor. */
export type ConditionSpec =
  | { kind: 'compare'; variable: string; op: ConditionOp; value: string }
  | { kind: 'visited'; slide: SlideId }
  /** F6 (L06): "visitou os slides…" (todos — o hub que só deixa seguir depois dos 3 lugares). */
  | { kind: 'visitedAll'; slides: SlideId[] }
  | { kind: 'has'; list: string; item: string }
  | { kind: 'free'; text: string };

/** Texto literal de um valor digitado para o tipo da variável. */
export function literalFor(type: VariableDef['type'] | undefined, value: string): string {
  const v = value.trim();
  // W17 (codigo-09): o MESMO número da grade de Variáveis/Dados ("1.500" = 1500, "1,5" = 1,5 — `parseNumber`)
  if (type === 'number') {
    const n = parseNumber(v);
    return n !== null ? String(n) : v || '0';
  }
  if (type === 'boolean') return /^(sim|true|verdadeiro|1)$/i.test(v) ? 'true' : 'false';
  return JSON.stringify(value);
}

/** O texto da expressão de uma condição do construtor. */
export function conditionText(spec: ConditionSpec, variables: readonly VariableDef[]): string {
  switch (spec.kind) {
    case 'compare': {
      const type = variables.find((v) => v.name === spec.variable)?.type;
      return `${spec.variable} ${spec.op} ${literalFor(type, spec.value)}`;
    }
    case 'visited':
      return `visited(${JSON.stringify(spec.slide)})`;
    case 'visitedAll':
      return spec.slides.map((s) => `visited(${JSON.stringify(s)})`).join(' and ') || 'true';
    case 'has':
      return `has(${spec.list}, ${JSON.stringify(spec.item)})`;
    case 'free':
      return spec.text;
  }
}

function literalValue(n: ExprAst): string | null {
  if (n.k === 'num') return String(n.v);
  if (n.k === 'str') return n.v;
  if (n.k === 'bool') return n.v ? 'sim' : 'não';
  if (n.k === 'un' && n.op === '-' && n.arg.k === 'num') return String(-n.arg.v);
  return null;
}

/** A condição como o construtor a mostra (forma simples reconhecida) — senão `free`. */
export function parseCondition(text: string, variables: readonly VariableDef[]): ConditionSpec {
  const r = tryParseExpr(text);
  const names = new Set(variables.map((v) => v.name));
  if (!r.ok) return { kind: 'free', text };
  const a = r.ast;
  if (a.k === 'bin' && ['==', '!=', '<', '<=', '>', '>='].includes(a.op) && a.l.k === 'id' && names.has(a.l.name)) {
    const value = literalValue(a.r);
    if (value !== null) return { kind: 'compare', variable: a.l.name, op: a.op as ConditionOp, value };
  }
  if (a.k === 'call' && a.name === 'visited' && a.args.length === 1 && a.args[0]?.k === 'str') {
    return { kind: 'visited', slide: a.args[0].v };
  }
  // F6 (L06): `visited("a") and visited("b") …` = "visitou os slides…"
  if (a.k === 'and') {
    const slides: SlideId[] = [];
    const walk = (n: ExprAst): boolean => {
      if (n.k === 'and') return walk(n.l) && walk(n.r);
      if (n.k === 'call' && n.name === 'visited' && n.args.length === 1 && n.args[0]?.k === 'str') {
        slides.push(n.args[0].v);
        return true;
      }
      return false;
    };
    if (walk(a)) return { kind: 'visitedAll', slides };
  }
  if (
    a.k === 'call' &&
    a.name === 'has' &&
    a.args.length === 2 &&
    a.args[0]?.k === 'id' &&
    names.has(a.args[0].name) &&
    a.args[1]?.k === 'str'
  ) {
    return { kind: 'has', list: a.args[0].name, item: a.args[1].v };
  }
  return { kind: 'free', text };
}

/** Identificadores livres (sem chamada) de uma expressão. */
function freeNames(ast: ExprAst, out: Set<string>): void {
  switch (ast.k) {
    case 'id':
      out.add(ast.name);
      return;
    case 'call':
      ast.args.forEach((x) => freeNames(x, out));
      return;
    case 'list':
      ast.items.forEach((x) => freeNames(x, out));
      return;
    case 'un':
      freeNames(ast.arg, out);
      return;
    case 'bin':
    case 'and':
    case 'or':
      freeNames(ast.l, out);
      freeNames(ast.r, out);
      return;
    case 'cond':
      freeNames(ast.c, out);
      freeNames(ast.t, out);
      freeNames(ast.f, out);
      return;
    default:
      return;
  }
}

/** Constantes da linguagem (não são variáveis). */
const CONSTANTS = new Set(['pi', 'e', '$']);

/**
 * Problema de uma expressão do jogo: sintaxe/função (`checkExpr`) ou variável não declarada
 * (`null` = serve). `variables` = nomes declarados. `context` (F6, L06): `trigger` nas condições que
 * dependem de MUDANÇAS — Regras, "Mostrar na sequência só quando…", "Só deixar avançar quando…" —
 * (sem `slideTime()` nem `rand()`: a mensagem do formato manda usar um temporizador).
 */
export function exprProblem(
  text: string,
  variables: readonly Pick<VariableDef, 'name'>[],
  context: 'game' | 'trigger' = 'game',
): string | null {
  if (!text.trim()) return 'Escreva uma condição.';
  const syntax = checkExpr(text, context);
  if (syntax) return syntax;
  const r = tryParseExpr(text);
  if (!r.ok) return r.error.message;
  const names = new Set<string>();
  freeNames(r.ast, names);
  const declared = new Set(variables.map((v) => v.name));
  const missing = [...names].filter((n) => !declared.has(n) && !CONSTANTS.has(n));
  if (missing.length)
    return `Variável não declarada: ${missing.join(', ')} (crie em Jogo › Variáveis ou use aspas para texto).`;
  // W17 (codigo-05): a comparação com um valor de OUTRO tipo nunca vale (quando as definições trazem o tipo)
  const typed = variables.filter(
    (v): v is Pick<VariableDef, 'name' | 'type'> => typeof (v as Partial<VariableDef>).type === 'string',
  );
  const bad = typed.length ? typeMismatch(text, typed) : null;
  if (!bad) return null;
  const want =
    bad.type === 'number' ? 'um número (sem aspas)' : bad.type === 'boolean' ? 'sim ou não' : 'um texto (entre aspas)';
  return `"${bad.name}" é ${typeLabel(bad.type)}: compare com ${want} — ${bad.literal} é de outro tipo e a condição nunca vale.`;
}

/**
 * Problema de um MODELO de texto (`"Placar: {Placar}"` — Rótulo de Variável, Trocar texto,
 * Mensagem): `{`/`}` sem par e, em cada parte `{…}`, o mesmo de `exprProblem` (sintaxe, função,
 * variável não declarada). `null` = serve. Usado na interface (vermelho antes de gravar) e no
 * comando do Rótulo de Variável (recusa).
 */
export function templateVariablesProblem(text: string, variables: readonly Pick<VariableDef, 'name'>[]): string | null {
  let parts: TemplatePart[];
  try {
    parts = parseTemplate(text);
  } catch (e) {
    return (e as Error).message;
  }
  for (const p of parts) {
    if ('expr' in p) {
      const problem = exprProblem(p.source, variables);
      if (problem) return problem;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// W17 (codigo-05): comparação de variável com literal de OUTRO tipo ("pontos == \"10\"" com pontos Número)
// ---------------------------------------------------------------------------

// fechamento da W17: as comparações `variável <op> literal` vêm do verificador (`variableComparisons`, uma
// implementação para o `expr.typeMismatch` do Verificar Jogo e para este construtor)
type Literal = ExprLiteral;
const comparisons = (ast: ExprAst): { name: string; lit: Literal }[] => variableComparisons(ast);

const TYPE_NAMES: Record<string, string> = { number: 'Número', string: 'Texto', boolean: 'Sim/Não', list: 'Lista' };

/**
 * A 1ª comparação de uma variável com um literal de OUTRO tipo (Número × texto, Sim/Não × número…): nunca é
 * verdadeira (a igualdade do jogo é estrita; ≥/≤ entre número e texto param a ação). `null` = nenhuma.
 */
export function typeMismatch(
  text: string,
  variables: readonly Pick<VariableDef, 'name' | 'type'>[],
): { name: string; type: VariableDef['type']; literal: string } | null {
  const r = tryParseExpr(text);
  if (!r.ok) return null;
  const types = new Map(variables.map((v) => [v.name, v.type] as const));
  for (const c of comparisons(r.ast)) {
    const type = types.get(c.name);
    if (!type || type === 'list' || type === c.lit.kind) continue;
    return {
      name: c.name,
      type,
      literal: typeof c.lit.value === 'string' ? JSON.stringify(c.lit.value) : String(c.lit.value),
    };
  }
  return null;
}

/** O literal no tipo novo (`null` = não dá para converter). */
function convertLiteral(lit: Literal, type: VariableDef['type']): string | null {
  if (type === 'number') {
    if (lit.kind === 'string') {
      const n = parseNumber(String(lit.value));
      return n === null ? null : String(n);
    }
    if (lit.kind === 'boolean') return null;
    return null;
  }
  if (type === 'string')
    return JSON.stringify(lit.kind === 'boolean' ? (lit.value ? 'sim' : 'não') : String(lit.value));
  if (type === 'boolean') {
    const s = String(lit.value).trim();
    if (/^(sim|true|verdadeiro|1)$/i.test(s)) return 'true';
    if (/^(não|nao|false|falso|0)$/i.test(s)) return 'false';
    return null;
  }
  return null;
}

/** Fim (exclusivo) do literal que começa em `pos`. */
function literalEnd(src: string, pos: number): number {
  const q = src[pos];
  if (q === '"' || q === "'") {
    for (let i = pos + 1; i < src.length; i++) {
      if (src[i] === '\\') i++;
      else if (src[i] === q) return i + 1;
    }
    return src.length;
  }
  const m = /^-?\s*(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|^(?:true|false)/.exec(src.slice(pos));
  return pos + (m ? m[0].length : 0);
}

/**
 * Troca, na expressão, os literais comparados com `name` pelo tipo novo da variável ("pontos == \"10\"" →
 * "pontos == 10" ao virar Número). Devolve o texto e quantas comparações NÃO deu para converter ("pontos == \"abc\"").
 */
export function retypeExpr(
  src: string,
  name: string,
  type: VariableDef['type'],
): { text: string; left: number; changed: number } {
  const r = tryParseExpr(src);
  if (!r.ok) return { text: src, left: 0, changed: 0 };
  const edits: { start: number; end: number; to: string }[] = [];
  let left = 0;
  for (const c of comparisons(r.ast)) {
    if (c.name !== name || type === 'list' || c.lit.kind === type) continue;
    const to = convertLiteral(c.lit, type);
    if (to === null) {
      left++;
      continue;
    }
    edits.push({ start: c.lit.pos, end: literalEnd(src, c.lit.pos), to });
  }
  let text = src;
  for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.to + text.slice(e.end);
  return { text, left, changed: edits.length };
}

/** O nome do tipo para a interface ("Número", "Texto", "Sim/Não", "Lista"). */
export function typeLabel(type: VariableDef['type']): string {
  return TYPE_NAMES[type] ?? type;
}
