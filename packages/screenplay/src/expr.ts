/**
 * Expressões do roteiro (ROTEIRO.md §7) → a linguagem de expressões do VNbobo (FORMATO §9): os açúcares `visto(…)`,
 * `flag(nome)`, `aqui/vezes/escolhido(…)` e os nomes com ponto. A validação é a do formato (`checkExpr`) — nenhuma
 * cópia do avaliador (PLANO_F8 regra 8). Puro. Dono: F8.03a.
 */
import { checkExpr, freeIdentifiers, tryParseExpr, type ExprContextKind } from '@vnbobo/format';
import type { JumpTarget } from './parse.ts';
import type { SourceLocation } from './types.ts';

/** Nome de variável do roteiro → identificador do formato (ponto → `__`). */
export function varName(name: string): string {
  return name.replace(/\./g, '__');
}

/** Funções de passagem (F8.14) do roteiro → função do formato. */
export const PASSAGE_SUGAR: Readonly<Record<string, { fn: string; inert: string }>> = Object.freeze({
  aqui: { fn: 'here', inert: 'false' },
  vezes: { fn: 'times', inert: '0' },
  escolhido: { fn: 'chosen', inert: 'null' },
});

export interface ExprEnv {
  /** Slide de um alvo (`#rotulo`, `CENA`, `CENA#rotulo`) para `visto(…)`; `null` = não existe. */
  readonly slideOf: (target: JumpTarget) => string | null;
  /** O formato já tem a função (`here`, `times`, `chosen`)? */
  readonly hasFunction: (name: string) => boolean;
  /** O slide do menu de um alvo, para `escolhido(#menu)` (F8.14). Padrão: `slideOf`. */
  readonly menuSlideOf?: (target: JumpTarget) => string | null;
}

export interface ExprIssue {
  readonly severity: 'error' | 'warning';
  readonly message: string;
}

export interface ExprResult {
  readonly source: string;
  readonly issues: readonly ExprIssue[];
  /** Variáveis lidas (já com `__`). */
  readonly reads: readonly string[];
}

const ID_START = /[A-Za-z_]/;
const ID_PART = /[A-Za-z0-9_]/;

function parseTargetArg(raw: string, at: SourceLocation): JumpTarget | null {
  const t = raw.trim();
  if (/^#[a-z0-9_][a-z0-9_-]*$/.test(t)) return { label: t.slice(1), raw: t, at };
  const m = /^([A-Za-z0-9][A-Za-z0-9_-]*)(?:#([a-z0-9_][a-z0-9_-]*))?$/.exec(t);
  if (!m) return null;
  return m[2] !== undefined
    ? { scene: m[1] as string, label: m[2], raw: t, at }
    : { scene: m[1] as string, raw: t, at };
}

/** Reescreve uma expressão do roteiro. `ctx` = contexto do formato (`game`, `trigger`, `profile`). */
export function translateExpr(
  src: string,
  env: ExprEnv,
  at: SourceLocation,
  ctx: ExprContextKind = 'game',
): ExprResult {
  const issues: ExprIssue[] = [];
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i] as string;
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[0-9.eE]/.test(src[j] as string)) j++;
      out += src.slice(i, j);
      i = j;
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < n && (ID_PART.test(src[j] as string) || (src[j] === '.' && ID_START.test(src[j + 1] ?? '')))) j++;
      const name = src.slice(i, j);
      let k = j;
      while (k < n && /\s/.test(src[k] as string)) k++;
      if (src[k] === '(') {
        // chamada: acha o ')' correspondente
        let depth = 0;
        let e = k;
        for (; e < n; e++) {
          const ch = src[e] as string;
          if (ch === '"' || ch === "'") {
            let q = e + 1;
            while (q < n && src[q] !== ch) q += src[q] === '\\' ? 2 : 1;
            e = q;
            continue;
          }
          if (ch === '(') depth++;
          else if (ch === ')' && --depth === 0) break;
        }
        const arg = src.slice(k + 1, e);
        if (name === 'visto' || Object.hasOwn(PASSAGE_SUGAR, name)) {
          const t = parseTargetArg(arg, at);
          if (!t) {
            issues.push({
              severity: 'error',
              message: `${name}(…) espera #rotulo, CENA ou CENA#rotulo (veio "${arg.trim()}")`,
            });
            out += 'null';
            i = e + 1;
            continue;
          }
          if (name === 'visto') {
            const slide = env.slideOf(t);
            if (!slide) {
              issues.push({
                severity: 'error',
                message: `visto(${t.raw}): o alvo não existe ou não tem slide depois dele`,
              });
              out += 'false';
            } else out += `visited(${JSON.stringify(slide)})`;
          } else {
            const sugar = PASSAGE_SUGAR[name] as { fn: string; inert: string };
            const slide = name === 'escolhido' ? (env.menuSlideOf ?? env.slideOf)(t) : env.slideOf(t);
            if (!slide) {
              issues.push({
                severity: 'error',
                message: `${name}(${t.raw}): o alvo não existe ou não tem slide depois dele`,
              });
              out += sugar.inert;
            } else if (!env.hasFunction(sugar.fn)) {
              issues.push({
                severity: 'warning',
                message: `${name}(…) ainda sem efeito: o formato não tem ${sugar.fn}() (F8.14) — vale ${sugar.inert} até lá`,
              });
              out += sugar.inert;
            } else out += `${sugar.fn}(${JSON.stringify(slide)})`;
          }
          i = e + 1;
          continue;
        }
        if (name === 'flag') {
          const a = arg.trim();
          out += /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(a) ? `flag(${JSON.stringify(a)})` : `flag(${arg})`;
          i = e + 1;
          continue;
        }
        if (name.includes('.')) issues.push({ severity: 'error', message: `função com ponto no nome: "${name}"` });
        out += name;
        i = j;
        continue;
      }
      out += varName(name);
      i = j;
      continue;
    }
    if (c === '=' && src[i + 1] !== '=' && !'!<>='.includes(src[i - 1] ?? '')) {
      issues.push({ severity: 'error', message: 'use "==" para comparar ("=" é atribuição)' });
      out += '==';
      i++;
      continue;
    }
    if (c === '#') {
      issues.push({ severity: 'error', message: '"#" só vale dentro de visto(…), aqui(…), vezes(…) e escolhido(…)' });
      i++;
      continue;
    }
    out += c;
    i++;
  }
  const source = out.trim();
  const reads: string[] = [];
  if (!issues.some((x) => x.severity === 'error')) {
    const problem = checkExpr(source, ctx);
    if (problem) issues.push({ severity: 'error', message: problem });
    else {
      const parsed = tryParseExpr(source);
      if (parsed.ok) reads.push(...freeIdentifiers(parsed.ast));
    }
  }
  return { source, issues, reads };
}
