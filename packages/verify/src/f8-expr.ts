/**
 * F8.16 — avisos novos do Verificar sobre as EXPRESSÕES (pelo índice único `exprs.ts`, sem reler o projeto):
 *
 * - `expr.passageOutside` (aviso): `here(slide)`/`times(slide)`/`chosen(slide)` com um slide de OUTRA seção que a do
 *   slide onde a expressão está (fora da seção valem falso/0/nulo — F8_DESENHO §2), e a leitura de uma variável
 *   `scope: 'section'` fora da seção dona (vale o `initial`). Só os lugares de SLIDE: as Regras do Capítulo e as
 *   cópias do projeto rodam em vários slides e ficam de fora.
 * - `expr.exclusiveVisited` (info): as condições de um slide testam, por `visited()`/`here()`, dois ou mais destinos
 *   do MESMO menu sem nenhuma condição que cite os dois juntos — num menu que volta a si (ou numa revisita), os dois
 *   ficam visitados e o eco mente; `chosen(<menu>)` diz o último escolhido.
 */
import { freeIdentifiers, type ExprAst, type ObjectId, type SlideId } from '@vnbobo/format';
import { VERIFY_CODES } from './config.ts';
import { isConditionSite, type ExprIndex } from './exprs.ts';
import type { ProjectModel } from './model.ts';
import type { VerifyIssue } from './types.ts';

const PASSAGE = new Set(['here', 'times', 'chosen']);

/** Chamadas `fn("literal")` de um conjunto de funções, em ordem. */
function slideCalls(ast: ExprAst, names: ReadonlySet<string>, out: { fn: string; slide: string }[] = []) {
  switch (ast.k) {
    case 'call':
      if (names.has(ast.name) && ast.args.length === 1 && ast.args[0]?.k === 'str')
        out.push({ fn: ast.name, slide: ast.args[0].v });
      for (const a of ast.args) slideCalls(a, names, out);
      break;
    case 'list':
      for (const a of ast.items) slideCalls(a, names, out);
      break;
    case 'un':
      slideCalls(ast.arg, names, out);
      break;
    case 'bin':
    case 'and':
    case 'or':
      slideCalls(ast.l, names, out);
      slideCalls(ast.r, names, out);
      break;
    case 'cond':
      slideCalls(ast.c, names, out);
      slideCalls(ast.t, names, out);
      slideCalls(ast.f, names, out);
      break;
    default:
      break;
  }
  return out;
}

export function checkPassageOutside(model: ProjectModel, exprs: ExprIndex): VerifyIssue[] {
  const sectionVars = new Map<string, string>();
  for (const v of model.project.variables)
    if (v.scope === 'section' && v.chapter !== undefined && v.section !== undefined)
      sectionVars.set(v.name, `${v.chapter}/${v.section}`);
  const out: VerifyIssue[] = [];
  const where = (s: SlideId): string | undefined => {
    const l = model.index.location.get(s);
    return l ? `${l.chapter}/${l.section}` : undefined;
  };
  for (const [slideId, sites] of exprs.bySlide) {
    const here = where(slideId);
    if (here === undefined) continue;
    for (const s of sites) {
      if (s.asts.length === 0) continue;
      const bad: string[] = [];
      for (const ast of s.asts) {
        for (const c of slideCalls(ast, PASSAGE)) {
          const sec = where(c.slide);
          if (sec !== undefined && sec !== here) bad.push(`${c.fn}("${c.slide}") é da seção ${sec}`);
        }
        if (sectionVars.size > 0)
          for (const id of freeIdentifiers(ast)) {
            const sec = sectionVars.get(id);
            if (sec !== undefined && sec !== here) bad.push(`a variável de seção "${id}" é da seção ${sec}`);
          }
      }
      const unique = [...new Set(bad)];
      if (unique.length === 0) continue;
      out.push({
        code: 'expr.passageOutside',
        severity: VERIFY_CODES['expr.passageOutside'].severity,
        message: `fora da passagem (este slide é da seção ${here}): ${unique.join('; ')} — fora da seção vale falso/0/nulo ou o valor inicial`,
        slideId,
        ...(s.site.objectId !== undefined ? { objectId: s.site.objectId } : {}),
      });
    }
  }
  return out;
}

export function checkExclusiveVisited(model: ProjectModel, exprs: ExprIndex): VerifyIssue[] {
  // destinos de cada menu (os `goto` do clique dos itens de `choices`)
  const menusOf = new Map<SlideId, SlideId[]>();
  for (const [menu, slide] of model.slides) {
    const items = new Set<ObjectId>(slide.choices?.items ?? []);
    if (items.size === 0) continue;
    for (const o of slide.objects) {
      if (!items.has(o.id)) continue;
      const visit = (
        list: readonly { do: string; slide?: string; then?: unknown; else?: unknown }[] | undefined,
      ): void => {
        for (const a of list ?? []) {
          if (a.do === 'goto' && typeof a.slide === 'string') {
            const l = menusOf.get(a.slide) ?? [];
            if (!l.includes(menu)) l.push(menu);
            menusOf.set(a.slide, l);
          }
          if (a.do === 'if') {
            visit(a.then as never);
            visit(a.else as never);
          }
        }
      };
      visit(o.on?.click as never);
    }
  }
  if (menusOf.size === 0) return [];
  const VISITED = new Set(['visited', 'here']);
  const out: VerifyIssue[] = [];
  for (const [slideId, sites] of exprs.bySlide) {
    /** menu → destinos testados neste slide; e os pares que aparecem JUNTOS numa mesma condição. */
    const tested = new Map<SlideId, Set<SlideId>>();
    const together = new Map<SlideId, Set<string>>();
    for (const s of sites) {
      if (!isConditionSite(s.site.where)) continue;
      for (const ast of s.asts) {
        const perMenu = new Map<SlideId, Set<SlideId>>();
        for (const c of slideCalls(ast, VISITED))
          for (const m of menusOf.get(c.slide) ?? []) {
            const t = perMenu.get(m) ?? new Set();
            t.add(c.slide);
            perMenu.set(m, t);
          }
        for (const [m, t] of perMenu) {
          const all = tested.get(m) ?? new Set();
          for (const x of t) all.add(x);
          tested.set(m, all);
          if (t.size >= 2) {
            const j = together.get(m) ?? new Set();
            j.add([...t].sort().join('|'));
            together.set(m, j);
          }
        }
      }
    }
    for (const [menu, t] of tested) {
      if (t.size < 2 || (together.get(menu)?.size ?? 0) > 0) continue;
      const list = [...t].sort((a, b) => (model.order.get(a) ?? 0) - (model.order.get(b) ?? 0));
      out.push({
        code: 'expr.exclusiveVisited',
        severity: VERIFY_CODES['expr.exclusiveVisited'].severity,
        message: `as condições testam ${list.length} destinos do menu ${menu} por visited()/here() (${list.join(', ')}) sem tratar "os dois": se o jogador voltar ao menu e escolher outro, os dois valem — use chosen("${menu}")`,
        slideId,
      });
    }
  }
  return out;
}
