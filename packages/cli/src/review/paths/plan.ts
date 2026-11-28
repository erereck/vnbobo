/**
 * PLANEJAR (estático) — `vnbobo caminhos` (F8.13b; F8_DESENHO §4). Dono: F8.13b.
 *
 * Do grafo de fluxo do `@vnbobo/verify` (`buildFlowGraph`: o mesmo do bot de playthrough da T10) saem os MENUS do
 * capítulo e as OPÇÕES (com os destinos de cada uma), as opções que caem no MESMO alvo e, da análise das expressões do
 * formato (`tryParseExpr`, `freeIdentifiers`), as CONDIÇÕES de navegação de cada slide e as variáveis que elas leem —
 * a base para marcar os ECOS (caixas condicionadas a variáveis escritas por escolhas). Nada aqui AVALIA uma condição
 * (PLANO_F8 regra 8): quem decide o que aparece é o runtime, na reprodução (`drive.ts`).
 */
import {
  childActionLists,
  findObject,
  forEachActionIn,
  freeIdentifiers,
  resolveSequential,
  tryParseExpr,
  type Action,
  type ChapterId,
  type ExprAst,
  type ObjectId,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { buildFlowGraph, type FlowGraph } from '@vnbobo/verify';

/** Uma opção de um menu (item de `Slide.choices`, ou objeto clicável de um slide que só espera clique). */
export interface PlannedOption {
  menu: SlideId;
  item: ObjectId;
  /** Posição no menu (0 = a primeira). */
  index: number;
  /** O texto da opção (o do objeto; vazio = sem texto). */
  label: string;
  /** Destinos estáticos (arestas do grafo de fluxo a partir deste objeto; `endShow`/`dynamic` quando é o caso). */
  targets: string[];
  /** Variáveis (e flags `flag:<nome>`) que as ações da opção gravam. */
  writes: string[];
  /** A opção tem condição de visibilidade/habilitação própria (`visibleWhen`/`enabledWhen`). */
  conditional: boolean;
}

export interface PlannedMenu {
  slide: SlideId;
  /** `choices` = menu de escolha; `clique` = slide sem toque nem escolhas que só sai por clique num objeto. */
  kind: 'choices' | 'clique';
  /** O texto da caixa do slide do menu (a pergunta), se houver. */
  question: string;
  options: PlannedOption[];
  /** Grupos de opções (≥ 2) com exatamente os mesmos destinos estáticos. */
  sameTarget: ObjectId[][];
}

/** Uma condição que decide uma navegação de `from` (um ramo de `if`, um `when`, o `showWhen` de um slide). */
export interface NavCondition {
  from: SlideId;
  /** Destino do ramo; `null` = não resolvido estaticamente (navegação dinâmica). */
  to: SlideId | null;
  /** A condição como o jogo a lê (`não (…)` para o ramo `else`). */
  cond: string;
  /** Variáveis lidas. */
  reads: string[];
  /** Slides citados por `chosen`/`here`/`times`/`visited` com argumento literal. */
  slideArgs: string[];
}

export interface ChapterPlan {
  chapter: ChapterId;
  graph: FlowGraph;
  /** Slides do capítulo, na ordem do projeto. */
  slides: readonly SlideId[];
  /** Menus do capítulo (na ordem dos slides). */
  menus: Map<SlideId, PlannedMenu>;
  /** Condições de navegação por slide de origem. */
  conditions: Map<SlideId, NavCondition[]>;
  /** Condição de exibição (`showWhen`) dos slides do capítulo que têm uma. */
  showWhen: Map<SlideId, NavCondition>;
  /** Variáveis (e `flag:<nome>`) gravadas por alguma opção de menu. */
  choiceWrites: Set<string>;
  /** Predecessores estáticos (arestas não passivas) de cada slide. */
  preds: Map<SlideId, Set<SlideId>>;
  /** Sucessores estáticos (arestas não passivas) de cada slide. */
  succs: Map<SlideId, Set<SlideId>>;
  /** O maior número de opções de um menu do capítulo (o limite de voltas de um laço). */
  maxOptions: number;
}

/** Texto puro de um objeto (forma com texto; grupos: os filhos em ordem). */
export function objectText(o: SceneObject | undefined): string {
  if (!o) return '';
  if (o.kind === 'group') return o.children.map(objectText).filter(Boolean).join(' ');
  if (o.kind !== 'shape' || !o.text) return '';
  return o.text.paragraphs
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Variáveis (e flags) que uma lista de ações grava, inclusive nas listas aninhadas. */
export function actionWrites(list: readonly Action[] | undefined): string[] {
  const out = new Set<string>();
  forEachActionIn(list, { where: 'plan' }, (a) => {
    if (a.do === 'setVar') out.add(a.name);
    else if (a.do === 'giveItem' || a.do === 'removeItem') out.add(a.list);
    else if (a.do === 'setFlag') out.add(`flag:${a.name}`);
  });
  return [...out].sort();
}

/** `chosen("x")`, `here("x")`, `times("x")`, `visited("x")`, `flag("x")` com argumento literal. */
function literalCalls(ast: ExprAst, out: { slides: Set<string>; flags: Set<string> }): void {
  const walk = (n: ExprAst): void => {
    switch (n.k) {
      case 'call': {
        const a = n.args[0];
        if (a?.k === 'str') {
          if (n.name === 'flag') out.flags.add(`flag:${a.v}`);
          else if (n.name === 'chosen' || n.name === 'here' || n.name === 'times' || n.name === 'visited')
            out.slides.add(a.v);
        }
        n.args.forEach(walk);
        return;
      }
      case 'list':
        n.items.forEach(walk);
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
}

/** O que uma expressão lê: variáveis (com `flag:<nome>` das flags literais) e slides citados. */
export function exprReads(src: string): { reads: string[]; slideArgs: string[] } {
  const r = tryParseExpr(src);
  if (!r.ok) return { reads: [], slideArgs: [] };
  const acc = { slides: new Set<string>(), flags: new Set<string>() };
  literalCalls(r.ast, acc);
  return { reads: [...new Set([...freeIdentifiers(r.ast), ...acc.flags])].sort(), slideArgs: [...acc.slides].sort() };
}

/** Destino estático de UMA ação de navegação (`null` = dinâmico ou fora do capítulo). */
function navTarget(graph: FlowGraph, from: SlideId, a: Action): SlideId | null | undefined {
  switch (a.do) {
    case 'goto':
      return a.slide;
    case 'next':
    case 'prev':
    case 'first':
    case 'last':
      return resolveSequential(graph.index, from, a.do);
    case 'call':
      return a.slide;
    case 'randomGoto':
    case 'lastViewed':
    case 'return':
    case 'endShow':
    case 'startChapter':
    case 'newGame':
      return null;
    default:
      return undefined; // não navega
  }
}

/** Condições de navegação de uma lista (com o caminho de condições até cada navegação). */
function collectConditions(
  graph: FlowGraph,
  from: SlideId,
  list: readonly Action[] | undefined,
  outer: string[],
  out: NavCondition[],
): void {
  for (const a of list ?? []) {
    const here = a.when ? [...outer, a.when] : outer;
    if (a.do === 'if') {
      collectConditions(graph, from, a.then, [...here, a.cond], out);
      if (a.else) collectConditions(graph, from, a.else, [...here, `não (${a.cond})`], out);
      continue;
    }
    const t = navTarget(graph, from, a);
    if (t !== undefined && here.length) {
      const cond = here.join(' e ');
      const reads = new Set<string>();
      const slideArgs = new Set<string>();
      for (const c of here) {
        const e = exprReads(c.replace(/^não \((.*)\)$/s, '$1'));
        e.reads.forEach((v) => reads.add(v));
        e.slideArgs.forEach((v) => slideArgs.add(v));
      }
      out.push({ from, to: t, cond, reads: [...reads].sort(), slideArgs: [...slideArgs].sort() });
    }
    for (const child of childActionLists(a)) collectConditions(graph, from, child, here, out);
  }
}

/** Todas as listas de ações de um slide que podem navegar (as mesmas fontes do `forEachAction` do formato). */
function actionLists(slide: Slide): (readonly Action[] | undefined)[] {
  const lists: (readonly Action[] | undefined)[] = [slide.advance.tapActions, slide.onEnter];
  const walk = (objs: readonly SceneObject[]): void => {
    for (const o of objs) {
      lists.push(o.on?.click, o.on?.hover);
      if (o.kind === 'shape')
        for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) lists.push(r.link?.click, r.link?.hover);
      if (o.kind === 'control' && o.control.type === 'textInput') lists.push(o.control.onSubmit);
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  for (const l of Object.values(slide.input ?? {})) lists.push(l);
  for (const t of slide.timers ?? []) lists.push(t.actions);
  for (const w of slide.watches ?? []) lists.push(w.actions);
  if (slide.module) lists.push(slide.module.onWin, slide.module.onLose, ...Object.values(slide.module.outcomes ?? {}));
  if (slide.challenge)
    lists.push(
      slide.challenge.onWin,
      slide.challenge.onLose,
      slide.challenge.onSkip,
      ...Object.values(slide.challenge.outcomes ?? {}),
    );
  return lists;
}

/** Texto da caixa de fala de um slide CRU (`Slide.line`: o resolvido já a transformou em objetos; vazio = sem fala). */
function lineText(slide: Slide): string {
  return (slide.line?.runs ?? [])
    .map((r) => r.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Planeja o capítulo: menus, opções, mesmos alvos, condições e predecessores. */
export function planChapter(project: Project, sections: readonly SectionFile[], chapter: ChapterId): ChapterPlan {
  const graph = buildFlowGraph(project, sections);
  const slides = graph.index.chapterSlides.get(chapter) ?? [];
  const raw = new Map<SlideId, Slide>();
  for (const s of sections) for (const sl of s.slides) raw.set(sl.id, sl);
  const preds = new Map<SlideId, Set<SlideId>>();
  const succs = new Map<SlideId, Set<SlideId>>();
  const edgesByObject = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    if (e.passive) continue;
    if (e.to !== 'endShow' && e.to !== 'dynamic') {
      let p = preds.get(e.to);
      if (!p) preds.set(e.to, (p = new Set()));
      p.add(e.from);
      let s = succs.get(e.from);
      if (!s) succs.set(e.from, (s = new Set()));
      s.add(e.to);
    }
    if (e.objectId && e.site === 'object.click') {
      const k = `${e.from}|${e.objectId}`;
      let t = edgesByObject.get(k);
      if (!t) edgesByObject.set(k, (t = new Set()));
      t.add(e.to);
    }
  }
  const menus = new Map<SlideId, PlannedMenu>();
  const conditions = new Map<SlideId, NavCondition[]>();
  const showWhen = new Map<SlideId, NavCondition>();
  const choiceWrites = new Set<string>();
  let maxOptions = 0;
  for (const id of slides) {
    const slide = graph.slides.get(id);
    if (!slide) continue;
    // condições de navegação deste slide
    const conds: NavCondition[] = [];
    for (const l of actionLists(slide)) collectConditions(graph, id, l, [], conds);
    if (conds.length) conditions.set(id, conds);
    const sw = graph.index.conditional.get(id);
    if (sw !== undefined) showWhen.set(id, { from: id, to: id, cond: sw, ...exprReads(sw) });
    // menus
    let items: ObjectId[] = [];
    let kind: PlannedMenu['kind'] = 'choices';
    if (slide.choices?.items.length) items = [...slide.choices.items];
    else if (!slide.advance.tapAnywhere && slide.advance.afterMs === undefined && !slide.module && !slide.challenge) {
      // slide que só sai por clique num objeto (pontos clicáveis, botões): cada objeto com clique é uma "opção"
      const found: ObjectId[] = [];
      const walk = (objs: readonly SceneObject[]): void => {
        for (const o of objs) {
          if (o.on?.click?.length) found.push(o.id);
          if (o.kind === 'group') walk(o.children);
        }
      };
      walk(slide.objects);
      if (found.length) {
        items = found;
        kind = 'clique';
      }
    }
    if (!items.length) continue;
    const options: PlannedOption[] = items.map((item, index) => {
      const o = findObject(slide.objects, item)?.object;
      const writes = actionWrites(o?.on?.click);
      if (kind === 'choices') writes.forEach((w) => choiceWrites.add(w));
      return {
        menu: id,
        item,
        index,
        label: objectText(o),
        targets: [...(edgesByObject.get(`${id}|${item}`) ?? [])].sort(),
        writes,
        conditional: o?.visibleWhen !== undefined || o?.enabledWhen !== undefined,
      };
    });
    const groups = new Map<string, ObjectId[]>();
    for (const op of options) {
      if (!op.targets.length) continue;
      const k = op.targets.join(',');
      groups.set(k, [...(groups.get(k) ?? []), op.item]);
    }
    menus.set(id, {
      slide: id,
      kind,
      question: lineText(raw.get(id) ?? slide),
      options,
      sameTarget: [...groups.values()].filter((g) => g.length > 1),
    });
    maxOptions = Math.max(maxOptions, options.length);
  }
  return { chapter, graph, slides, menus, conditions, showWhen, choiceWrites, preds, succs, maxOptions };
}

/** Chave estável de uma opção (`<slide do menu>|<objeto>`). */
export const optionKey = (menu: SlideId, item: ObjectId): string => `${menu}|${item}`;
