/**
 * FRASES LEGÍVEIS da lógica (dono: L06 — PLANO_F6 regra 8; F6_DESENHO §D5.4, §D5.7): o que dispara sozinho nunca é
 * invisível — cada condição, regra e temporizador vira uma frase no estilo do E11 ("Quando Placar ≥ 3: Ir para:
 * Vitória (slide 7)", "A cada 1 s: Subtrair 1 de Tempo", "Avançar após 5 s para: Falhou (slide 12)", "visitou
 * Parque (slide 3), Praia (slide 4) e Cais (slide 5)", "tem o item Chave").
 *
 * As frases servem às Configurações de Ação, aos selos (miniatura, Classificação, palco, Painel de Seleção), à
 * janela Link e ao painel F2 da prévia. PURO (sem DOM): a condição é lida pela ÁRVORE da expressão do formato
 * (`tryParseExpr`), nunca por regex no texto — o que não é reconhecido aparece como a expressão, só com os
 * operadores trocados pelos símbolos (≥, ≤, ≠, "e", "ou", "não"), sem mexer no que está entre aspas.
 */
import {
  tryParseExpr,
  type Action,
  type ExprAst,
  type SlideId,
  type SlideTimer,
  type VariableDef,
  type Watch,
} from '@vnbobo/format';
import { actionPhrase, fmtMs, type PhraseContext } from '../actions/catalog.ts';
import { phraseContext, slidePhrase } from '../actions/context.ts';
import type { EditorDoc } from '../doc/model.ts';
import { itemLabel } from './items.ts';

/** Operadores do construtor → símbolo na frase. */
export const OP_SYMBOLS: Readonly<Record<string, string>> = {
  '==': '=',
  '!=': '≠',
  '>=': '≥',
  '<=': '≤',
  '>': '>',
  '<': '<',
};

/** Valor literal como a pessoa leu no construtor ("3", "Ana", "sim"). */
function literalText(n: ExprAst): string | null {
  if (n.k === 'num') return String(n.v).replace('.', ',');
  if (n.k === 'str') return `"${n.v}"`;
  if (n.k === 'bool') return n.v ? 'sim' : 'não';
  if (n.k === 'null') return 'nada';
  if (n.k === 'un' && n.op === '-' && n.arg.k === 'num') return `−${String(n.arg.v).replace('.', ',')}`;
  return null;
}

/**
 * Frase de uma parte simples da condição (variável · operador · valor; visitou; tem o item) ou `null` se não for
 * uma forma do construtor.
 */
function simplePhrase(a: ExprAst, doc: EditorDoc, vars: ReadonlySet<string>): string | null {
  if (a.k === 'bin' && a.op in OP_SYMBOLS && a.l.k === 'id' && vars.has(a.l.name)) {
    const v = literalText(a.r);
    if (v !== null) return `${a.l.name} ${OP_SYMBOLS[a.op]} ${v}`;
  }
  if (a.k === 'call' && a.name === 'visited' && a.args.length === 1 && a.args[0]?.k === 'str')
    return `visitou ${slidePhrase(doc, a.args[0].v)}`;
  if (a.k === 'call' && a.name === 'has' && a.args.length === 2 && a.args[0]?.k === 'id' && a.args[1]?.k === 'str') {
    const list = a.args[0].name;
    const lists = doc.project.variables.filter((v) => v.type === 'list');
    const item = itemLabel(doc, list, a.args[1].v);
    return lists.length > 1 ? `tem o item ${item} (${list})` : `tem o item ${item}`;
  }
  if (a.k === 'un' && a.op === '!') {
    const inner = a.arg.k === 'call' ? simplePhrase(a.arg, doc, vars) : null;
    if (inner?.startsWith('visitou ')) return `não ${inner}`;
    if (inner?.startsWith('tem o item ')) return `não ${inner}`;
  }
  return null;
}

/** As partes de uma cadeia `a and b and c` (ou `or`). */
function chain(a: ExprAst, k: 'and' | 'or'): ExprAst[] {
  return a.k === k ? [...chain(a.l, k), ...chain(a.r, k)] : [a];
}

/** "A, B e C" (ou "A, B ou C"). */
function joinList(items: readonly string[], last: 'e' | 'ou'): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;
}

/** Troca os operadores pelos símbolos fora das aspas ("Placar >= 3 and not x" → "Placar ≥ 3 e não x"). */
export function prettyExpr(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i] as string;
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const two = text.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '!=' || two === '==') {
      out += OP_SYMBOLS[two];
      i += 2;
      continue;
    }
    if (two === '&&' || two === '||') {
      out += two === '&&' ? 'e' : 'ou';
      i += 2;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i))?.[0];
    if (word) {
      const prev = i > 0 ? (text[i - 1] as string) : ' ';
      const free = !/[A-Za-z0-9_#]/.test(prev);
      out += free && word === 'and' ? 'e' : free && word === 'or' ? 'ou' : free && word === 'not' ? 'não' : word;
      i += word.length;
      continue;
    }
    out += ch === '!' && text[i + 1] !== '=' ? 'não ' : ch;
    i++;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Frase de uma CONDIÇÃO ("Placar ≥ 3", "visitou Parque (slide 3) e Praia (slide 4)", "tem o item Chave"). As formas
 * do construtor (e cadeias delas com "e"/"ou") viram frase; o resto, a expressão com os símbolos.
 */
export function conditionPhrase(text: string, doc: EditorDoc): string {
  const r = tryParseExpr(text);
  if (!r.ok) return prettyExpr(text);
  const vars = new Set(doc.project.variables.map((v) => v.name));
  for (const k of ['and', 'or'] as const) {
    const parts = chain(r.ast, k);
    if (parts.length < 2) continue;
    const phrases = parts.map((p) => simplePhrase(p, doc, vars));
    if (phrases.every((p): p is string => p !== null)) {
      // "visitou A, B e C" — o verbo uma vez só quando todas as partes são "visitou"
      if (phrases.every((p) => p.startsWith('visitou ')))
        return `visitou ${joinList(
          phrases.map((p) => p.slice('visitou '.length)),
          k === 'and' ? 'e' : 'ou',
        )}`;
      return joinList(phrases, k === 'and' ? 'e' : 'ou');
    }
  }
  return simplePhrase(r.ast, doc, vars) ?? prettyExpr(text);
}

/** "Somar 1 em Placar; Ir para: Vitória (slide 7)" — as 2 primeiras ações e "(+N)". */
export function actionsPhrase(list: readonly Action[] | undefined, p: PhraseContext): string {
  const l = list ?? [];
  if (!l.length) return 'nada';
  const shown = l.slice(0, 2).map((a) => actionPhrase(a, p));
  return `${shown.join('; ')}${l.length > 2 ? ` (+${l.length - 2})` : ''}`;
}

/** Contexto de frases com as condições legíveis (o `if`/`when` das ações usam). */
export function logicPhraseContext(doc: EditorDoc, current: SlideId | null): PhraseContext {
  return {
    ...phraseContext(doc, current),
    condition: (text) => conditionPhrase(text, doc),
    item: (list, key) => itemLabel(doc, list, key),
  };
}

/** "1 s", "1,5 s", "300 ms". */
export const seconds = fmtMs;

/** Frase de um TEMPORIZADOR ("Após 3 s: Ir para: Falhou (slide 6)", "A cada 1 s (se Vida > 0): …"). */
export function timerPhrase(
  t: Pick<SlideTimer, 'afterMs' | 'repeat' | 'when' | 'actions'>,
  doc: EditorDoc,
  slide: SlideId | null,
): string {
  const p = logicPhraseContext(doc, slide);
  const head = `${t.repeat ? 'A cada' : 'Após'} ${seconds(t.afterMs)}`;
  const cond = t.when !== undefined ? ` (se ${conditionPhrase(t.when, doc)})` : '';
  return `${head}${cond}: ${actionsPhrase(t.actions, p)}`;
}

/** Frase de uma REGRA ("Quando Placar ≥ 3: …", "Quando Vida mudar: …", "Quando Vida ou Placar mudarem (e …): …"). */
export function watchPhrase(
  w: Pick<Watch, 'vars' | 'when' | 'actions'>,
  doc: EditorDoc,
  slide: SlideId | null,
): string {
  const p = logicPhraseContext(doc, slide);
  const vars = w.vars ?? [];
  let head: string;
  if (vars.length) {
    head = `Quando ${joinList(vars, 'ou')} ${vars.length > 1 ? 'mudarem' : 'mudar'}`;
    if (w.when !== undefined) head += ` (e ${conditionPhrase(w.when, doc)})`;
  } else head = `Quando ${conditionPhrase(w.when ?? 'false', doc)}`;
  return `${head}: ${actionsPhrase(w.actions, p)}`;
}

/** O que a condição espera, com os valores de AGORA das variáveis dela ("Placar = 2"). */
export function nowText(text: string, values: Readonly<Record<string, unknown>>, defs: readonly VariableDef[]): string {
  const r = tryParseExpr(text);
  if (!r.ok) return '';
  const names = new Set(defs.map((d) => d.name));
  const used: string[] = [];
  const walk = (n: ExprAst): void => {
    if (n.k === 'id' && names.has(n.name) && !used.includes(n.name)) used.push(n.name);
    else if (n.k === 'call') n.args.forEach(walk);
    else if (n.k === 'list') n.items.forEach(walk);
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
  walk(r.ast);
  const show = (v: unknown): string =>
    v === undefined
      ? '?'
      : typeof v === 'number'
        ? String(v).replace('.', ',')
        : typeof v === 'boolean'
          ? v
            ? 'sim'
            : 'não'
          : Array.isArray(v)
            ? `[${v.map((x) => String(x)).join(', ')}]`
            : JSON.stringify(v);
  if (used.length === 1) return show(values[used[0] as string]);
  return used.map((n) => `${n} = ${show(values[n])}`).join(', ');
}
