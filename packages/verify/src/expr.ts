/**
 * Expressões que olham objetos: `visible(ref)` e `textOf(ref)` (FORMATO §9). Sem estado de
 * mundo, o runtime só enxerga a BASE do objeto se ele estiver no slide ATUAL; senão devolve
 * `true`/`""`. Referência literal a objeto de OUTRO slide cuja base é oculta ou condicional
 * (`visibleWhen` nele ou num grupo ancestral) — ou tem texto, para `textOf` — dá resultado
 * diferente do que o autor vê no editor → `expr.crossSlideBase`. ID que não é objeto nem
 * identidade → `expr.unknownRef`.
 *
 * W17 (codigo-01): parâmetro `slideId` do catálogo `GAME_FUNCTIONS` (hoje `visited("…")`) com slide LITERAL que
 * não existe no projeto → `expr.unknownRef` também: o runtime procura o ID nos visitados como está (não segue
 * `redirects`), então a chamada é SEMPRE falsa — o caso do slide excluído quando a expressão foi escrita à mão.
 * W17 (codigo-05): comparação `variável <op> literal` com o literal de OUTRO tipo → `expr.typeMismatch`
 * (`variableComparisons` é também a do construtor de condições do editor).
 */
import { GAME_FUNCTIONS, type ExprAst, type SceneObject, type SlideId } from '@vnbobo/format';
import { VERIFY_CODES } from './config.ts';
import { messageWhere, type ExprIndex, type IndexedSite } from './exprs.ts';
import { isBaseHidden, isOnSlide, type ObjectEntry, type ProjectModel } from './model.ts';
import type { VerifyIssue } from './types.ts';

/** Visita cada chamada de função da AST (em pré-ordem). */
function forEachCall(ast: ExprAst, visit: (call: Extract<ExprAst, { k: 'call' }>) => void): void {
  switch (ast.k) {
    case 'call':
      visit(ast);
      ast.args.forEach((x) => forEachCall(x, visit));
      return;
    case 'list':
      ast.items.forEach((x) => forEachCall(x, visit));
      return;
    case 'un':
      forEachCall(ast.arg, visit);
      return;
    case 'bin':
    case 'and':
    case 'or':
      forEachCall(ast.l, visit);
      forEachCall(ast.r, visit);
      return;
    case 'cond':
      forEachCall(ast.c, visit);
      forEachCall(ast.t, visit);
      forEachCall(ast.f, visit);
      return;
    default:
      return;
  }
}

/** Chamadas `visible("…")`/`textOf("…")` com argumento LITERAL. */
function objectCalls(ast: ExprAst, out: { fn: 'visible' | 'textOf'; ref: string }[]): void {
  forEachCall(ast, (c) => {
    const arg = c.args[0];
    if ((c.name === 'visible' || c.name === 'textOf') && arg?.k === 'str') out.push({ fn: c.name, ref: arg.v });
  });
}

/** W17 (codigo-01): as funções do catálogo com parâmetro `slideId` → as posições dele (pelo `GAME_FUNCTIONS`). */
const SLIDE_PARAMS: ReadonlyMap<string, readonly number[]> = new Map(
  GAME_FUNCTIONS.flatMap((f) => {
    const at = f.params.flatMap((p, i) => (p.type === 'slideId' ? [i] : []));
    return at.length ? [[f.name, at] as const] : [];
  }),
);

/** Chamadas com slide LITERAL num parâmetro `slideId` (`visited("ep1.s262")`). */
function slideCalls(ast: ExprAst, out: { fn: string; ref: string }[]): void {
  forEachCall(ast, (c) => {
    for (const i of SLIDE_PARAMS.get(c.name) ?? []) {
      const arg = c.args[i];
      if (arg?.k === 'str') out.push({ fn: c.name, ref: arg.v });
    }
  });
}

function hasText(o: SceneObject): boolean {
  if (o.kind === 'shape' && o.text) return o.text.paragraphs.some((p) => p.runs.some((r) => r.text.trim() !== ''));
  if (o.kind === 'control' && o.control.type === 'label') return o.control.text.trim() !== '';
  return false;
}

/**
 * Base que o runtime NÃO enxerga de fora do slide (descrita), ou `null`. `visible`: no slide do
 * objeto o runtime avalia `hidden` E `visibleWhen` do objeto e dos grupos ancestrais
 * (`visibleOnSlide` de `runtime/src/core/actions.ts`); fora dele devolve `true` — base oculta ou
 * condicional dá outro resultado. `textOf`: fora do slide devolve `""`.
 */
function baseDiffers(fn: 'visible' | 'textOf', entry: ObjectEntry): string | null {
  if (fn === 'textOf') return hasText(entry.object) ? 'base com texto' : null;
  if (isBaseHidden(entry)) return 'base OCULTA';
  if ([...entry.ancestors, entry.object].some((x) => x.visibleWhen !== undefined))
    return 'base condicional (visibleWhen)';
  return null;
}

/**
 * F6 (L03): as expressões vêm do índice ÚNICO (`exprs.ts`, pelo `forEachExprSite` do formato) — antes era uma
 * lista própria (ações + `visibleWhen`/`enabledWhen`/rótulo). O texto do lugar nas mensagens continua o de antes
 * (`messageWhere`): nos projetos sem F6 os achados são os MESMOS.
 */
export function checkExpressions(model: ProjectModel, exprs: ExprIndex): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  for (const [slideId, sites] of exprs.bySlide) {
    for (const site of sites) {
      if (site.kind === 'varName' || (!site.source.includes('visible') && !site.source.includes('textOf'))) continue;
      const calls: { fn: 'visible' | 'textOf'; ref: string }[] = [];
      for (const ast of site.asts) objectCalls(ast, calls);
      for (const c of calls) {
        const problem = classify(model, slideId, c.fn, c.ref);
        if (!problem) continue;
        issues.push({
          code: problem.code,
          severity: VERIFY_CODES[problem.code].severity,
          message: `${c.fn}("${c.ref}") em ${messageWhere(site.site.where)}: ${problem.message}`,
          slideId,
          ...(site.site.objectId ? { objectId: site.site.objectId } : {}),
        });
      }
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------------
// W17 (codigo-05): comparação de variável com literal de OUTRO tipo
// ---------------------------------------------------------------------------------------------------

/** Literal de expressão comparável (número, texto, sim/não; `-3` conta como número). */
export interface ExprLiteral {
  kind: 'number' | 'string' | 'boolean';
  value: number | string | boolean;
  /** Posição na fonte (a do nó). */
  pos: number;
}

/** Os operadores de comparação da linguagem (FORMATO §9). */
export const COMPARE_OPS: ReadonlySet<string> = new Set(['==', '!=', '<', '<=', '>', '>=']);

/** O nó é um literal comparável? */
export function exprLiteral(n: ExprAst): ExprLiteral | null {
  if (n.k === 'num') return { kind: 'number', value: n.v, pos: n.pos };
  if (n.k === 'str') return { kind: 'string', value: n.v, pos: n.pos };
  if (n.k === 'bool') return { kind: 'boolean', value: n.v, pos: n.pos };
  if (n.k === 'un' && n.op === '-' && n.arg.k === 'num') return { kind: 'number', value: -n.arg.v, pos: n.pos };
  return null;
}

/**
 * As comparações `variável <op> literal` (ou `literal <op> variável`) de uma expressão, em pré-ordem. Uma só
 * implementação para o verificador (`expr.typeMismatch`) e o construtor de condições do editor
 * (`editor/src/actions/condition.ts`: o aviso vermelho e a troca do literal quando a variável muda de tipo).
 */
export function variableComparisons(ast: ExprAst): { name: string; op: string; lit: ExprLiteral }[] {
  const out: { name: string; op: string; lit: ExprLiteral }[] = [];
  const walk = (n: ExprAst): void => {
    switch (n.k) {
      case 'bin':
        if (COMPARE_OPS.has(n.op)) {
          const l = n.l.k === 'id' ? exprLiteral(n.r) : null;
          const r = n.r.k === 'id' ? exprLiteral(n.l) : null;
          if (n.l.k === 'id' && l) out.push({ name: n.l.name, op: n.op, lit: l });
          else if (n.r.k === 'id' && r) out.push({ name: n.r.name, op: n.op, lit: r });
        }
        walk(n.l);
        walk(n.r);
        return;
      case 'and':
      case 'or':
        walk(n.l);
        walk(n.r);
        return;
      case 'un':
        walk(n.arg);
        return;
      case 'call':
        n.args.forEach(walk);
        return;
      case 'list':
        n.items.forEach(walk);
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
  return out;
}

const KIND_TEXT: Readonly<Record<string, string>> = { number: 'número', string: 'texto', boolean: 'sim/não' };

/** O que a comparação de tipos diferentes faz no jogo (a igualdade é estrita; `<`/`>` entre tipos lançam). */
function mismatchConsequence(op: string): string {
  if (op === '==') return 'nunca é verdadeira';
  if (op === '!=') return 'é sempre verdadeira';
  return 'o jogo não consegue comparar e a ação não roda';
}

/**
 * W17 (codigo-05): `pontos == "10"` com `pontos` Número (a variável que MUDOU de tipo, ou o literal digitado com
 * aspas) — em qualquer expressão ou modelo do jogo (slides e Regras do Capítulo) → `expr.typeMismatch`, uma vez por
 * comparação diferente em cada lugar. Listas ficam de fora (`has`/`count` são as funções delas).
 */
export function checkTypeMismatch(model: ProjectModel, exprs: ExprIndex): VerifyIssue[] {
  const types = new Map(model.project.variables.map((v) => [v.name, v.type] as const));
  const issues: VerifyIssue[] = [];
  for (const s of exprs.sites) {
    if (s.kind === 'varName' || s.site.copy || s.site.context === 'profile') continue;
    const seen = new Set<string>();
    for (const ast of s.asts)
      for (const c of variableComparisons(ast)) {
        const type = types.get(c.name);
        if (!type || type === 'list' || type === c.lit.kind) continue;
        const lit = typeof c.lit.value === 'string' ? JSON.stringify(c.lit.value) : String(c.lit.value);
        const key = `${c.name}|${c.op}|${lit}`;
        if (seen.has(key)) continue;
        seen.add(key);
        issues.push({
          code: 'expr.typeMismatch',
          severity: VERIFY_CODES['expr.typeMismatch'].severity,
          message: `comparação ${c.name} ${c.op} ${lit} em ${messageWhere(s.site.where)}${chapterNote(model, s)}: "${c.name}" é ${KIND_TEXT[type] ?? type} e ${lit} é ${KIND_TEXT[c.lit.kind]} — ${mismatchConsequence(c.op)}`,
          ...(s.slideId !== undefined ? { slideId: s.slideId } : {}),
          ...(s.site.objectId ? { objectId: s.site.objectId } : {}),
        });
      }
  }
  return issues;
}

/**
 * Capítulo dono de uma expressão FORA dos slides (Regra do Capítulo): ` do capítulo <id> «<título>»` (o mesmo texto
 * das regras `logic.*` — o painel cita o capítulo pelo nome); vazio nos slides.
 */
function chapterNote(model: ProjectModel, s: IndexedSite): string {
  if (s.slideId !== undefined || s.site.chapterId === undefined) return '';
  const title = model.chapters.get(s.site.chapterId)?.title.replace(/[«»]/g, '').trim();
  return ` do capítulo ${s.site.chapterId}${title ? ` «${title}»` : ''}`;
}

/**
 * W17 (codigo-01): `visited("<slide que não existe>")` — o parâmetro `slideId` do `GAME_FUNCTIONS` — em qualquer
 * expressão ou modelo do jogo (slides e Regras do Capítulo) → `expr.unknownRef`. Slide excluído com
 * redirecionamento de saves: a mensagem cita o destino (é para onde os visitados do save foram).
 */
export function checkSlideRefs(model: ProjectModel, exprs: ExprIndex): VerifyIssue[] {
  const names = [...SLIDE_PARAMS.keys()];
  if (!names.length) return [];
  const redirects = model.project.redirects?.slides ?? {};
  const issues: VerifyIssue[] = [];
  for (const s of exprs.sites) {
    if (s.kind === 'varName' || s.site.copy || s.site.context === 'profile') continue;
    if (!names.some((n) => s.source.includes(n))) continue;
    const calls: { fn: string; ref: string }[] = [];
    for (const ast of s.asts) slideCalls(ast, calls);
    const seen = new Set<string>();
    for (const c of calls) {
      const key = `${c.fn}|${c.ref}`;
      if (model.slides.has(c.ref) || seen.has(key)) continue;
      seen.add(key);
      const to = Object.hasOwn(redirects, c.ref) ? redirects[c.ref] : undefined;
      issues.push({
        code: 'expr.unknownRef',
        severity: VERIFY_CODES['expr.unknownRef'].severity,
        message: `${c.fn}("${c.ref}") em ${messageWhere(s.site.where)}${chapterNote(model, s)}: não é slide do projeto${to ? ` (excluído; os saves vão para ${to})` : ''} — ${c.fn}() é sempre falso`,
        ...(s.slideId !== undefined ? { slideId: s.slideId } : {}),
        ...(s.site.objectId ? { objectId: s.site.objectId } : {}),
      });
    }
  }
  return issues;
}

function classify(
  model: ProjectModel,
  current: SlideId,
  fn: 'visible' | 'textOf',
  ref: string,
): { code: 'expr.crossSlideBase' | 'expr.unknownRef'; message: string } | null {
  const fallback = fn === 'visible' ? 'true' : '""';
  const obj = model.objects.get(ref);
  if (obj) {
    // F5: herdado e objeto do layout também estão no palco do slide (resolvido)
    const why = isOnSlide(model, current, ref) ? null : baseDiffers(fn, obj);
    if (why === null) return null;
    const where = obj.layout ? `é do layout «${obj.layout.name}» (que este slide não usa)` : `está em ${obj.slide}`;
    return {
      code: 'expr.crossSlideBase',
      message: `o objeto ${where} e tem ${why}; sem estado de mundo o runtime devolve ${fallback} fora daquele slide`,
    };
  }
  // F5: o ID da LINHAGEM de uma cópia desvinculada continua valendo (`answersToId`)
  const byIdentity = model.identities.get(ref);
  const same = byIdentity ?? model.aliases.get(ref);
  if (same) {
    if (same.some((e) => isOnSlide(model, current, e.object.id))) return null;
    const what = byIdentity ? 'a identidade' : 'o objeto original (das cópias desvinculadas)';
    for (const e of same) {
      const why = baseDiffers(fn, e);
      if (why !== null)
        return {
          code: 'expr.crossSlideBase',
          message: `${what} só existe em outros slides (ex. ${e.object.id}, ${why}); sem estado de mundo o runtime devolve ${fallback}`,
        };
    }
    return null;
  }
  return { code: 'expr.unknownRef', message: 'não é ID de objeto nem identidade do projeto' };
}
