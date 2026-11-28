/**
 * Índice das EXPRESSÕES do projeto, montado UMA vez por verificação (F6 — L03): todo `ExprSource`,
 * `TemplateString` e `VariableName` dos slides RESOLVIDOS e do `project.json`, pelo percurso ÚNICO do
 * formato (`forEachExprSite`, FORMATO §5.9.10) — o verificador não mantém lista de "onde há expressão"
 * à mão. Cada expressão/modelo é analisado uma vez; `expr.ts` (`visible`/`textOf`) e `logic.ts` (as
 * regras `logic.*`) leem daqui.
 *
 * Slides: o RESOLVIDO (os objetos herdados e os do layout entram em cada slide que os mostra, como no
 * resto do verificador; `collapse.ts` agrupa os achados). Projeto: as Regras do Capítulo, as cópias
 * `Section.conditional` (`copy`), `unlockWhen` (`profile`), as variáveis (`definition`/`alias`) e as
 * correções de save; os objetos dos LAYOUTS ficam de fora aqui (eles já aparecem nos slides que usam o
 * layout — contar duas vezes mudaria os achados).
 */
import {
  forEachExprSite,
  parseTemplate,
  tryParseExpr,
  type ExprAst,
  type ExprSite,
  type ExprSiteKind,
  type SlideId,
} from '@vnbobo/format';
import type { ProjectModel } from './model.ts';

export interface IndexedSite {
  source: string;
  kind: ExprSiteKind;
  site: ExprSite;
  /** Slide (resolvido) onde está; ausente = `project.json` (regras do capítulo, cópias…). */
  slideId?: SlideId;
  /** Expressões analisadas (uma; num modelo, uma por `{…}`; vazio = sintaxe inválida — o validador acusa). */
  asts: readonly ExprAst[];
}

export interface ExprIndex {
  /** Na ordem: slides (ordem do projeto) e depois o projeto. */
  sites: readonly IndexedSite[];
  bySlide: ReadonlyMap<SlideId, readonly IndexedSite[]>;
}

function parse(source: string, kind: ExprSiteKind): ExprAst[] {
  if (kind === 'varName') return [];
  if (kind === 'expr') {
    const r = tryParseExpr(source);
    return r.ok ? [r.ast] : [];
  }
  if (!source.includes('{')) return [];
  try {
    return parseTemplate(source).flatMap((p) => ('expr' in p ? [p.expr] : []));
  } catch {
    return []; // modelo inválido: o validador do formato já recusa
  }
}

export function buildExprIndex(model: ProjectModel): ExprIndex {
  const sites: IndexedSite[] = [];
  const bySlide = new Map<SlideId, IndexedSite[]>();
  for (const [slideId, slide] of model.slides) {
    const list: IndexedSite[] = [];
    forEachExprSite(slide, (source, kind, site) => {
      list.push({ source, kind, site, slideId, asts: parse(source, kind) });
    });
    bySlide.set(slideId, list);
    for (const s of list) sites.push(s);
  }
  forEachExprSite(model.project, (source, kind, site) => {
    if (site.layoutId !== undefined) return; // os objetos do layout já entram pelos slides que o usam
    sites.push({ source, kind, site, asts: parse(source, kind) });
  });
  return { sites, bySlide };
}

/** Prefixo de um lugar da F6 com ID (`slide.timer:<id>`, `slide.watch:<id>`, `chapter.watch:<id>`). */
const F6_SITE = /^((?:slide|chapter)\.(?:timer|watch)):([^.>[\]]+)/;

/** O lugar é uma CONDIÇÃO (`when`, `if.cond`, `visibleWhen`/`enabledWhen`, `showWhen`, `advance.when`)? */
export function isConditionSite(where: string): boolean {
  return (
    where.endsWith('.when') ||
    where.endsWith('>if.cond') ||
    where === 'object.visibleWhen' ||
    where === 'object.enabledWhen' ||
    where === 'slide.showWhen'
  );
}

/**
 * O `where` do formato (`object.click>if>setVar.value`) no texto que o verificador já usava nas mensagens
 * antes da F6 (`object.click > setVar.value`, `visibleWhen`, `control.label`) — as frases do editor e da
 * CLI leem essas mensagens.
 *
 * Os lugares da F6 com ID (`slide.timer:t1`, `slide.watch:w1`, `chapter.watch:cw1`) saem SEM `:` —
 * `slide.timer[t1].when`, `slide.timer[t1] > if.cond` —, porque as frases antigas do editor cortam o lugar
 * no primeiro `:` (`em ([^:]+): …`): com o `:` o achado de um temporizador ou regra virava a frase geral
 * (correção final da L03).
 */
export function messageWhere(raw: string): string {
  const where = raw.replace(F6_SITE, '$1[$2]');
  const parts = where.split('>');
  if (parts.length >= 2) return `${parts[0]} > ${parts[parts.length - 1]}`;
  if (where === 'object.visibleWhen') return 'visibleWhen';
  if (where === 'object.enabledWhen') return 'enabledWhen';
  if (where === 'control.label.text') return 'control.label';
  return where;
}
