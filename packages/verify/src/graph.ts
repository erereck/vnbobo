/**
 * Grafo de FLUXO: nós = slides; arestas = toda navegação possível. Semântica (normativa no
 * formato; aqui só é APLICADA):
 *
 * - Listas de ações: navegação acumulada, vale a ÚLTIMA (`listNavigation`) — mas só uma navegação
 *   que SEMPRE produz pedido em runtime anula as anteriores (`alwaysNavigates`); `onExit` não gera
 *   aresta (o runtime ignora); listas que nunca rodam (clique sem folha alcançável ou sem `ui` num
 *   slide `tapAnywhere`, `hit: 'none'` nele ou num grupo ancestral, `input.confirm` em slide de
 *   fala) não geram aresta — as de `tapAnywhere` que iriam para outro lugar viram `flow.inertNav`.
 * - Sequencial SEMPRE por `resolveSequential`; `next` no último slide → `Chapter.onEnd`
 *   (`endShow` ou `loop` = `chapter.start`); `prev` no primeiro não faz nada.
 * - Auto-avanço (`afterMs` definido) → `next` (`via: 'auto'`); `advance.onClick` só fora do
 *   modo quiosque (`via: 'tap'`).
 * - Módulos/desafios: `onWin`/`onLose`/`onSkip`/`outcomes` (condicionais; filtro `moduleOutcomes`);
 *   um `checkpoint` explícito (do slide OU das ações `startModule`/`challenge`) ganha aresta
 *   PASSIVA de `retry`.
 * - Pausa (`Chapter.pauseSlide`): sobreposição. Abre a partir de qualquer slide do capítulo
 *   (`player.pauseEverywhere`) ou dos que têm `pause`/`menu pause|inventory`; as ações dela
 *   navegam a partir do slide de BAIXO (arestas `overlay`, que não livram de beco sem saída).
 * - `call` → chamado; `return` → cada CHAMADOR cuja região contém o slide (região = o que se
 *   alcança do chamado sem passar por `return`/`call`/limpeza de pilha), e o `fallback` quando o
 *   slide pode ser alcançado com a PILHA VAZIA (fluxo principal: entradas e destinos de arestas
 *   que limpam a pilha — `gameOver {slide}`, `newGame`, `startChapter`). O `fallback` é resolvido
 *   DENTRO da busca (só depende de a base estar no fluxo principal). `lastViewed` → cada
 *   predecessor ALCANÇÁVEL (histórico). As voltas a chamadores e o `lastViewed` são dinâmicos:
 *   ponto fixo monotônico junto com a alcançabilidade (limite `maxFixedPointIterations`; sem
 *   convergir → `flow.incomplete`).
 * - `gameOver` sem slide, `retry`, `load` → `dynamic`; `endShow` → `endShow`; `newGame` →
 *   `project.start` (ou início do capítulo); `startChapter` → início do capítulo (+ `dynamic` no
 *   `continue`); `randomGoto` → todos (condicionais); `menu title|chapters` → `endShow` e
 *   `menu load` → `dynamic` (saídas, fora das regiões e da alcançabilidade).
 */
import {
  childActionLists,
  isNavigationAction,
  resolveSequential,
  type Action,
  type ChapterId,
  type ObjectId,
  type Project,
  type SectionFile,
  type SequentialNav,
  type SlideId,
} from '@vnbobo/format';
import {
  collectActionLists,
  ignoredOnHud,
  isTapAnywhereInert,
  labeledChildLists,
  listNavigation,
  outcomeAllowed,
  type ActionList,
  type AlwaysNavigates,
} from './actions.ts';
import { VERIFY_CONFIG } from './config.ts';
import { ReachIndex } from './reach.ts';
import { buildModel, chapterOf, isOverlaySlide, showsHud, type ProjectModel } from './model.ts';
import type { FlowEdge, FlowGraph, FlowOptions, ModuleOutcomeMode } from './types.ts';

/** Pedido de navegação de uma ação, já posicionado (dono, base da navegação relativa). */
export interface NavRequest {
  /** Slide cujas listas contêm a ação. */
  owner: SlideId;
  /** Slide de referência para `next`/`prev`/`lastViewed`/`return` (o dono, ou o slide de baixo da pausa). */
  base: SlideId;
  overlay?: SlideId;
  action: Action;
  /** `via` diferente de `action.do` (auto-avanço, `onClick`). */
  via?: FlowEdge['via'];
  site: string;
  objectId?: ObjectId;
  conditional: boolean;
  /** F6: pedido de uma Regra do Capítulo (a aresta ganha `rule` e é passiva). */
  rule?: ChapterId;
  /** F6: pedido do HUD do capítulo sobre o slide de baixo (a aresta é passiva). */
  hud?: boolean;
}

/** Ação descartada por "vale a última" (para `flow.navShadowed`). */
export interface ShadowedNav {
  /** Slide da lista; ausente = Regra do Capítulo (`chapter`). */
  slide?: SlideId;
  /** F6: capítulo da Regra do Capítulo. */
  chapter?: ChapterId;
  site: string;
  objectId?: ObjectId;
  action: Action;
}

/** Navegação dentro de `onExit` (para `flow.navInOnExit`). */
export interface ExitNav {
  slide: SlideId;
  action: Action;
}

/**
 * Navegação de uma lista que nunca roda por causa do `tapAnywhere` (clique não-`ui`,
 * `input.confirm`) e que iria para um destino que o toque do slide NÃO leva (para `flow.inertNav`).
 */
export interface InertNav {
  slide: SlideId;
  site: string;
  objectId?: ObjectId;
  /** Navegações perdidas (descritas). */
  lost: string[];
  /** Destinos do toque do slide (descritos). */
  tap: string[];
}

/**
 * Regiões chamadas: a região de um chamado = o que se alcança dele sem passar por `return`,
 * `call` (a continuação de uma chamada aninhada é o próprio chamador), limpeza de pilha
 * (`gameOver`, `retry`, `load`, `newGame`, `startChapter`), `endShow`, ABERTURA da pausa ou
 * aresta passiva. A navegação feita NA pausa sobre um slide da região não mexe na pilha
 * (FORMATO §5.6, §8.2: `enterSlide` só empilha em `call`): o destino faz parte da região.
 */
export interface CallAnalysis {
  /** Chamado → chamadores (alcançáveis). */
  callers: Map<SlideId, Set<SlideId>>;
  /** Região do chamado, na ordem do projeto. */
  region(callee: SlideId): SlideId[];
  /** Algum slide da região executa `return` (contexto normal)? */
  hasReturn(callee: SlideId): boolean;
  /**
   * A região sai SÓ por limpeza de pilha (`gameOver`, `retry`, `load`, `newGame`, `startChapter`):
   * tem pelo menos uma e nenhuma saída que mantenha o quadro (`endShow`, menu do player).
   */
  stackCleared(callee: SlideId): boolean;
  /**
   * Primeiro slide da região (ordem do projeto), ≠ chamado, que está no fluxo principal e NÃO
   * executa `return` (um slide que faz `return` desempilha o quadro ali; se ele também segue
   * adiante, os destinos entram na região e são conferidos).
   */
  leak(callee: SlideId): SlideId | undefined;
}

/** Tudo o que as checagens de fluxo precisam (o grafo público é um subconjunto). */
export interface FlowAnalysis {
  model: ProjectModel;
  mode: ModuleOutcomeMode;
  edges: FlowEdge[];
  entries: SlideId[];
  reachable: Set<SlideId>;
  /**
   * Alcançáveis com a PILHA VAZIA (o "fluxo principal"): a partir das entradas e dos destinos de
   * arestas que limpam a pilha, sem `call` nem a volta do `return` a um chamador; o `fallback` do
   * `return` com a pilha vazia faz parte dele.
   */
  mainFlow: Set<SlideId>;
  /** Slides alcançados em contexto NORMAL (entrada ou aresta que não seja só "abrir a pausa"). */
  normalEntered: Set<SlideId>;
  /** Regiões chamadas por `call`. */
  calls: CallAnalysis;
  /** Arestas que só ABREM a pausa. */
  openers: Set<FlowEdge>;
  shadowed: ShadowedNav[];
  exitNavs: ExitNav[];
  inertNavs: InertNav[];
  /**
   * Capítulos que cada slide CONCLUI: `completeChapter` numa lista que roda (inclusive `onExit`, que
   * só ignora navegação; resultados de módulo pelo filtro `moduleOutcomes`); sem `chapter` = o atual.
   */
  completes: Map<SlideId, Set<ChapterId>>;
  /** O ponto fixo convergiu? (`false` = resultado PARCIAL; `flow.incomplete`.) */
  converged: boolean;
  /** Iterações do ponto fixo. */
  iterations: number;
}

const SEQUENTIAL = new Set(['next', 'prev', 'first', 'last'] as const);
/** Arestas que encerram a análise de uma região chamada (limpam a pilha ou não seguem o chamado). */
const REGION_STOP = new Set<FlowEdge['via']>([
  'call',
  'return',
  'gameOver',
  'retry',
  'load',
  'newGame',
  'startChapter',
  'endShow',
]);
/** Ações que LIMPAM a pilha de chamadas (FORMATO §8.2). */
const STACK_CLEARING = new Set<FlowEdge['via']>(['gameOver', 'retry', 'load', 'newGame', 'startChapter']);
/** Das que limpam, as que chegam a um SLIDE conhecido com a pilha vazia (semeiam o fluxo principal). */
const CLEARS_TO_SLIDE = new Set<FlowEdge['via']>(['gameOver', 'newGame', 'startChapter']);

function isSlideTarget(to: FlowEdge['to']): to is SlideId {
  return to !== 'endShow' && to !== 'dynamic';
}

function edgeKey(e: FlowEdge): string {
  return [
    e.from,
    e.to,
    e.via,
    e.objectId ?? '',
    e.site ?? '',
    e.overlay ?? '',
    e.conditional ? 1 : 0,
    e.passive ? 1 : 0,
  ].join('|');
}

function tapAnywhereActive(model: ProjectModel, slideId: SlideId): boolean {
  const s = model.slides.get(slideId);
  return s?.advance.tapAnywhere === true && model.project.player.dialogueTapAdvance !== false;
}

function onEndTarget(model: ProjectModel, base: SlideId): SlideId | 'endShow' | null {
  const ch = chapterOf(model, base);
  if (!ch) return null;
  return ch.onEnd === 'loop' ? ch.start : 'endShow';
}

/** F6: `skip` que pula TODO slide com "Mostrar na sequência só quando…" (todas as condições falsas). */
export function skipAllConditional(model: ProjectModel): (id: SlideId) => boolean {
  return (id) => model.conditional.has(id);
}

/** Destinos possíveis de uma navegação sequencial a partir de `base` (F6: com "mostrar na sequência só quando…"). */
export interface SequentialTargets {
  /** Na ordem: o slide que a sequência pega com as condições verdadeiras, depois os seguintes que não pulam. */
  targets: (SlideId | 'endShow')[];
  /** Mais de um destino possível, ou nenhum dependendo das condições (`prev` com tudo pulado). */
  conditional: boolean;
}

/**
 * Navegação sequencial com `showWhen` (F6_DESENHO §D4.1): quem chega por sequência ganha arestas para o
 * slide com condição E para o seguinte que não pula (condicionais). Sem condição = `resolveSequential` puro
 * (o MESMO destino de antes). Pela norma do formato (§5.9.3), a partir de um OCULTO o `skip` não é
 * consultado (o vizinho), e `first`/`last` sem nenhum que apareça dão o primeiro/último do capítulo.
 */
export function sequentialTargets(model: ProjectModel, base: SlideId, nav: SequentialNav): SequentialTargets {
  const skipped = new Set<SlideId>();
  const targets: (SlideId | 'endShow')[] = [];
  let ended = false;
  for (;;) {
    const t = resolveSequential(model.index, base, nav, skipped.size ? { skip: (id) => skipped.has(id) } : {});
    if (t === null) {
      ended = true;
      if (nav === 'next') {
        const end = onEndTarget(model, base);
        if (end !== null && !targets.includes(end)) targets.push(end);
      }
      break;
    }
    if (targets.includes(t)) break;
    targets.push(t);
    if (!model.conditional.has(t)) break;
    skipped.add(t);
  }
  return { targets, conditional: targets.length > 1 || (ended && skipped.size > 0 && nav !== 'next') };
}

/**
 * A navegação SEMPRE produz um pedido em runtime a partir de `base`? (`runtime/src/core/actions.ts`:
 * alvo inexistente falha e é ignorado; `prev` no primeiro slide, `lastViewed` sem histórico e
 * `return { fallback: 'none' }` com a pilha vazia não fazem nada.) Só essas anulam as anteriores.
 */
function alwaysNavigates(model: ProjectModel, base: SlideId): AlwaysNavigates {
  const ok = (id: SlideId): boolean => model.slides.has(id);
  return (a) => {
    switch (a.do) {
      case 'goto':
      case 'call':
        return ok(a.slide);
      case 'randomGoto':
        return a.slides.length > 0 && a.slides.every(ok);
      case 'gameOver':
        return a.slide === undefined || ok(a.slide);
      case 'next':
        return resolveSequential(model.index, base, 'next') !== null || onEndTarget(model, base) !== null;
      case 'prev':
      case 'first':
      case 'last':
        // F6: com todas as condições de sequência falsas (o pior caso) ainda há destino?
        return (
          resolveSequential(
            model.index,
            base,
            a.do,
            model.conditional.size ? { skip: skipAllConditional(model) } : {},
          ) !== null
        );
      case 'lastViewed':
        return false;
      case 'return':
        return a.fallback !== 'none';
      case 'newGame':
        return a.chapter === undefined || model.chapters.has(a.chapter);
      case 'startChapter':
        return model.chapters.has(a.chapter);
      default:
        return true; // endShow, retry, load
    }
  };
}

interface SlideRequests {
  /** Pedidos de navegação (base = `ctx.base`). */
  normal: NavRequest[];
  /** Arestas fixas extras (menus do player, `retry` para checkpoints). */
  extra: FlowEdge[];
  /** Ações que abrem a pausa (`pause`, `menu pause|inventory`). */
  opensPause: boolean;
}

/** Onde os pedidos de um slide valem: no próprio slide, ou na sobreposição de pausa/HUD sobre `base`. */
interface RequestContext {
  base: SlideId;
  overlay?: SlideId;
  /** F6: Regra do Capítulo disparando sobre `base` (arestas passivas com `rule`). */
  rule?: ChapterId;
  /** F6: a sobreposição é o HUD do capítulo (arestas passivas). */
  hud?: boolean;
}

interface Sink {
  shadowed: ShadowedNav[];
  exitNavs: ExitNav[];
}

function requestsFromList(
  model: ProjectModel,
  slide: SlideId,
  l: ActionList,
  mode: ModuleOutcomeMode,
  ctx: RequestContext,
  out: SlideRequests,
  shadowed: ShadowedNav[] | null,
): void {
  const nav = listNavigation(l.list, mode, alwaysNavigates(model, ctx.base));
  if (shadowed)
    for (const s of nav.shadowed)
      shadowed.push({
        ...(ctx.rule !== undefined ? { chapter: ctx.rule } : { slide }),
        site: l.where,
        ...(l.objectId ? { objectId: l.objectId } : {}),
        action: s.action,
      });
  const at = {
    site: l.where,
    ...(l.objectId ? { objectId: l.objectId } : {}),
    ...(ctx.overlay ? { overlay: ctx.overlay } : {}),
  };
  // F6: o que nasce de uma Regra do Capítulo ou do HUD é passivo (não livra o slide de beco sem saída)
  const side = {
    ...(ctx.rule !== undefined ? { rule: ctx.rule } : {}),
    ...(ctx.rule !== undefined || ctx.hud ? { passive: true } : {}),
  };
  for (const c of nav.effective)
    out.normal.push({
      owner: slide,
      base: ctx.base,
      action: c.action,
      ...at,
      conditional: l.conditional || c.conditional,
      ...(ctx.rule !== undefined ? { rule: ctx.rule } : {}),
      ...(ctx.hud ? { hud: true } : {}),
    });
  for (const m of nav.menus) {
    const a = m.action;
    const conditional = l.conditional || m.conditional;
    if (a.do === 'pause' || a.menu === 'pause' || a.menu === 'inventory') out.opensPause = true;
    // menus do player que levam para fora do slide: SAÍDA (não passiva), sem alvo de slide
    else if (a.menu === 'title' || a.menu === 'chapters')
      out.extra.push({ from: ctx.base, to: 'endShow', via: 'menu', ...at, conditional, ...side });
    else if (a.menu === 'load')
      out.extra.push({ from: ctx.base, to: 'dynamic', via: 'menu', ...at, conditional, ...side });
  }
  // `startModule`/`challenge` com checkpoint explícito: o `retry` volta para ele
  for (const c of nav.checkpoints) {
    const cp = c.action.checkpoint;
    if (cp === undefined || cp === slide || !model.slides.has(cp)) continue;
    out.extra.push({ from: ctx.base, to: cp, via: 'retry', ...at, conditional: true, ...side, passive: true });
  }
}

/** Pedidos de um slide (listas já coletadas) no contexto `ctx`. */
function slideRequests(
  model: ProjectModel,
  slideId: SlideId,
  lists: readonly ActionList[],
  mode: ModuleOutcomeMode,
  ctx: RequestContext,
  sink: Sink | null,
): SlideRequests {
  const slide = model.slides.get(slideId);
  const out: SlideRequests = { normal: [], extra: [], opensPause: false };
  if (!slide) return out;
  const overlay = ctx.overlay !== undefined;
  for (const l of lists) {
    if (l.context === 'onExit') {
      if (sink && !overlay) collectExitNavs(slideId, l.list, sink.exitNavs);
      continue;
    }
    if (l.inert || !outcomeAllowed(l.outcome, mode)) continue;
    // na sobreposição de pausa o avanço do próprio slide de pausa não roda; no HUD também não valem os
    // temporizadores, as regras, o módulo e o desafio do slide do HUD (FORMATO §5.9.4)
    if (overlay && (ctx.hud ? ignoredOnHud(l) : l.where === 'advance.tap')) continue;
    requestsFromList(model, slideId, l, mode, ctx, out, sink?.shadowed ?? null);
  }
  if (!overlay) {
    // F6: "Só deixar avançar quando…" (`advance.when`) torna o avanço condicional
    const gated = slide.advance.when !== undefined;
    if (slide.advance.afterMs !== undefined)
      out.normal.push({
        owner: slideId,
        base: slideId,
        action: { do: 'next' },
        via: 'auto',
        site: 'advance.afterMs',
        conditional: gated,
      });
    if (slide.advance.onClick && !model.project.player.kiosk)
      out.normal.push({
        owner: slideId,
        base: slideId,
        action: { do: 'next' },
        via: 'tap',
        site: 'advance.onClick',
        conditional: gated,
      });
    for (const holder of [slide.module, slide.challenge])
      if (holder?.checkpoint !== undefined && holder.checkpoint !== slideId && model.slides.has(holder.checkpoint))
        out.extra.push({
          from: slideId,
          to: holder.checkpoint,
          via: 'retry',
          site: holder === slide.module ? 'module.checkpoint' : 'challenge.checkpoint',
          conditional: true,
          passive: true,
        });
  }
  return out;
}

/**
 * Capítulos que as listas que RODAM de um slide concluem (`completeChapter`). Sem `chapter` = o
 * capítulo atual: o do slide e, para um `pauseSlide`, os capítulos que o usam (na sobreposição o
 * capítulo atual é o do slide de baixo).
 */
function completedChapters(
  model: ProjectModel,
  slideId: SlideId,
  lists: readonly ActionList[],
  mode: ModuleOutcomeMode,
): Set<ChapterId> {
  const out = new Set<ChapterId>();
  const current = new Set<ChapterId>([
    ...(model.pauseSlides.get(slideId) ?? []),
    ...(model.hudSlides.get(slideId) ?? []),
  ]);
  const own = chapterOf(model, slideId);
  if (own) current.add(own.id);
  const visit = (list: readonly Action[]): void => {
    for (const a of list) {
      if (a.do === 'completeChapter') {
        if (a.chapter !== undefined) out.add(a.chapter);
        else for (const c of current) out.add(c);
      }
      for (const child of labeledChildLists(a)) if (outcomeAllowed(child.outcome, mode)) visit(child.list);
    }
  };
  for (const l of lists) if (!l.inert && outcomeAllowed(l.outcome, mode)) visit(l.list);
  return out;
}

function collectExitNavs(slide: SlideId, list: readonly Action[], out: ExitNav[]): void {
  const visit = (l: readonly Action[]): void => {
    for (const a of l) {
      if (isNavigationAction(a)) out.push({ slide, action: a });
      for (const child of childActionLists(a)) visit(child);
    }
  };
  visit(list);
}

/** Arestas de um pedido que NÃO depende do histórico (tudo menos `lastViewed`/`return`). */
function staticEdges(model: ProjectModel, r: NavRequest): FlowEdge[] {
  const a = r.action;
  const base: Omit<FlowEdge, 'to' | 'via'> = {
    from: r.base,
    conditional: r.conditional,
    site: r.site,
    ...(r.objectId ? { objectId: r.objectId } : {}),
    ...(r.overlay ? { overlay: r.overlay } : {}),
    ...(r.rule !== undefined ? { rule: r.rule } : {}),
    ...(r.rule !== undefined || r.hud ? { passive: true } : {}),
  };
  const via = r.via ?? a.do;
  const to = (target: FlowEdge['to'], extra: Partial<FlowEdge> = {}): FlowEdge => ({
    ...base,
    to: target,
    via,
    ...extra,
  });
  const slideOk = (id: SlideId): boolean => model.slides.has(id);
  switch (a.do) {
    case 'goto':
    case 'call':
      return slideOk(a.slide) ? [to(a.slide)] : [];
    case 'next':
    case 'prev':
    case 'first':
    case 'last': {
      if (model.conditional.size === 0) {
        const t = resolveSequential(model.index, r.base, a.do);
        if (t) return [to(t)];
        if (a.do !== 'next') return [];
        const end = onEndTarget(model, r.base);
        return end ? [to(end)] : [];
      }
      // F6: "mostrar na sequência só quando…" — o slide com condição E o seguinte que não pula
      const seq = sequentialTargets(model, r.base, a.do);
      return seq.targets.map((t) => (seq.conditional ? to(t, { conditional: true }) : to(t)));
    }
    case 'endShow':
      return [to('endShow')];
    case 'randomGoto':
      return a.slides.filter(slideOk).map((s) => to(s, { conditional: true }));
    case 'gameOver':
      if (a.slide === undefined) return [to('dynamic')];
      return slideOk(a.slide) ? [to(a.slide)] : [];
    case 'retry':
    case 'load':
      return [to('dynamic')];
    case 'newGame': {
      const target = a.chapter !== undefined ? model.chapters.get(a.chapter)?.start : model.project.start;
      return target !== undefined && slideOk(target) ? [to(target)] : [];
    }
    case 'startChapter': {
      const ch = model.chapters.get(a.chapter);
      if (!ch || !slideOk(ch.start)) return [];
      return a.mode === 'continue'
        ? [to(ch.start, { conditional: true }), to('dynamic', { conditional: true })]
        : [to(ch.start)];
    }
    default:
      return [];
  }
}

function isDynamic(r: NavRequest): boolean {
  return r.action.do === 'lastViewed' || r.action.do === 'return';
}

/** Descrição curta de uma navegação (mensagens). */
export function describeNav(a: Action): string {
  switch (a.do) {
    case 'goto':
    case 'call':
      return `${a.do} ${a.slide}`;
    case 'gameOver':
      return a.slide ? `gameOver ${a.slide}` : 'gameOver';
    case 'startChapter':
      return `startChapter ${a.chapter}`;
    case 'newGame':
      return a.chapter ? `newGame ${a.chapter}` : 'newGame';
    default:
      return a.do;
  }
}

/** Destinos comparáveis de um pedido (para `flow.inertNav`): slide, `endShow`, `dynamic:<via>` ou `@lastViewed`/`@return`. */
function requestKeys(model: ProjectModel, r: NavRequest): string[] {
  if (isDynamic(r)) return [`@${r.action.do}`];
  return staticEdges(model, r).map((e) => (e.to === 'dynamic' ? `dynamic:${e.via}` : e.to));
}

/** Listas inertes por `tapAnywhere` cuja navegação iria para onde o toque NÃO leva. */
function collectInertNavs(
  model: ProjectModel,
  slideId: SlideId,
  lists: readonly ActionList[],
  req: SlideRequests,
  mode: ModuleOutcomeMode,
  out: InertNav[],
): void {
  const inert = lists.filter((l) => isTapAnywhereInert(l) && outcomeAllowed(l.outcome, mode));
  if (inert.length === 0) return;
  const tapRequests = req.normal.filter((r) => r.site === 'advance.tap');
  const tap = new Set(tapRequests.flatMap((r) => requestKeys(model, r)));
  const always = alwaysNavigates(model, slideId);
  for (const l of inert) {
    const lost: string[] = [];
    for (const c of listNavigation(l.list, mode, always).effective) {
      const r: NavRequest = { owner: slideId, base: slideId, action: c.action, site: l.where, conditional: false };
      const keys = requestKeys(model, r);
      // sem destino (prev no 1º slide; alvo inexistente já é `flow.deadLink`) ou igual ao toque: nada se perde
      if (keys.length === 0 || keys.every((k) => tap.has(k))) continue;
      const sequential = SEQUENTIAL.has(c.action.do as 'next') && keys.length === 1;
      lost.push(`${describeNav(c.action)}${sequential ? ` → ${keys[0]}` : ''}`);
    }
    if (lost.length > 0)
      out.push({
        slide: slideId,
        site: l.where,
        ...(l.objectId ? { objectId: l.objectId } : {}),
        lost,
        tap: [...tap],
      });
  }
}

/**
 * Destinos de um pedido dinâmico numa iteração do ponto fixo: `dyn` = predecessores (`lastViewed`)
 * ou chamadores (`return`); `fallback` = destino do `return` com a pilha vazia (base no fluxo
 * principal).
 */
interface DynamicTargets {
  dyn: Set<SlideId>;
  /** F6: mais de um quando o `next` passa por slides com "mostrar na sequência só quando…". */
  fallback?: (SlideId | 'endShow')[];
}

/** Monta o grafo e as estruturas derivadas (alcançáveis, regiões de `call`, fluxo principal). */
export function analyzeFlow(model: ProjectModel, opts: FlowOptions = {}): FlowAnalysis {
  const mode: ModuleOutcomeMode = opts.moduleOutcomes ?? 'all';
  const maxIterations = Math.max(1, opts.maxFixedPointIterations ?? VERIFY_CONFIG.maxFixedPointIterations);
  const { project } = model;
  const sink: Sink = { shadowed: [], exitNavs: [] };
  const inertNavs: InertNav[] = [];

  const entries: SlideId[] = [];
  for (const id of [project.start, ...project.chapters.map((c) => c.start)])
    if (model.slides.has(id) && !entries.includes(id)) entries.push(id);

  // --- pedidos estáticos de cada slide --------------------------------------------------
  const staticList: FlowEdge[] = [];
  const dynamicRequests: NavRequest[] = [];
  /** Pedidos do slide de pausa em contexto NORMAL (ativados se ele for alcançado normalmente). */
  const pauseNormal = new Map<SlideId, SlideRequests>();
  const pauseLists = new Map<SlideId, ActionList[]>();
  const opensPause = new Set<SlideId>();
  const completes = new Map<SlideId, Set<ChapterId>>();
  const addRequests = (req: SlideRequests): void => {
    staticList.push(...req.extra);
    for (const r of req.normal) {
      if (isDynamic(r)) dynamicRequests.push(r);
      else staticList.push(...staticEdges(model, r));
    }
  };
  for (const [id, slide] of model.slides) {
    const lists = collectActionLists(slide, { tapAnywhere: tapAnywhereActive(model, id) });
    const req = slideRequests(model, id, lists, mode, { base: id }, sink);
    if (req.opensPause) opensPause.add(id);
    const done = completedChapters(model, id, lists, mode);
    if (done.size > 0) completes.set(id, done);
    collectInertNavs(model, id, lists, req, mode, inertNavs);
    // sobreposições (pausa e, F6, HUD): os pedidos normais só valem se o slide for alcançado normalmente
    if (isOverlaySlide(model, id)) {
      pauseNormal.set(id, req);
      pauseLists.set(id, lists);
      continue;
    }
    addRequests(req);
  }

  // --- F6: Regras do Capítulo (valem em todo slide do capítulo; arestas passivas com `rule`) ----------
  for (const ch of project.chapters) {
    if (!ch.watches?.length) continue;
    const lists: ActionList[] = ch.watches.map((w) => ({
      where: `chapter.watch:${w.id}`,
      list: w.actions,
      conditional: true,
      context: 'normal',
    }));
    const bases = (model.index.chapterSlides.get(ch.id) ?? []).filter(
      (s) => model.slides.has(s) && !isOverlaySlide(model, s),
    );
    bases.forEach((s, i) => {
      const out: SlideRequests = { normal: [], extra: [], opensPause: false };
      for (const l of lists)
        // "vale a última" é da lista, não do slide: as navegações anuladas saem UMA vez, pelo capítulo
        requestsFromList(model, s, l, mode, { base: s, rule: ch.id }, out, i === 0 ? sink.shadowed : null);
      if (out.opensPause) opensPause.add(s);
      addRequests(out);
    });
    // `completeChapter` numa regra do capítulo: o fim é alcançável de qualquer slide dele
    const ruleCompletes = new Set<ChapterId>();
    const visit = (list: readonly Action[]): void => {
      for (const a of list) {
        if (a.do === 'completeChapter') ruleCompletes.add(a.chapter ?? ch.id);
        for (const c of labeledChildLists(a)) if (outcomeAllowed(c.outcome, mode)) visit(c.list);
      }
    };
    for (const w of ch.watches) visit(w.actions);
    if (ruleCompletes.size)
      for (const s of bases) {
        const set = completes.get(s) ?? new Set<ChapterId>();
        for (const c of ruleCompletes) set.add(c);
        completes.set(s, set);
      }
  }

  // --- sobreposição de pausa ------------------------------------------------------------
  const openers = new Set<FlowEdge>();
  for (const [pauseId, chapterIds] of model.pauseSlides) {
    const lists = pauseLists.get(pauseId) ?? [];
    for (const chapterId of chapterIds) {
      const chapterSlides = model.index.chapterSlides.get(chapterId) ?? [];
      const below = project.player.pauseEverywhere ? chapterSlides : chapterSlides.filter((s) => opensPause.has(s));
      for (const s of below) {
        if (s === pauseId) continue;
        const open: FlowEdge = {
          from: s,
          to: pauseId,
          via: 'pause',
          conditional: false,
          overlay: pauseId,
          passive: true,
        };
        openers.add(open);
        staticList.push(open);
        // pedidos da pausa como sobreposição sobre `s` (sem avanço próprio; sombras já contadas)
        const req = slideRequests(model, pauseId, lists, mode, { base: s, overlay: pauseId }, null);
        for (const r of req.normal) {
          if (isDynamic(r)) dynamicRequests.push(r);
          else staticList.push(...staticEdges(model, r));
        }
        staticList.push(...req.extra);
      }
    }
  }

  // --- F6: HUD do capítulo (FORMATO §5.9.4): montado sobre cada slide do capítulo que o mostra; só objetos
  // com interação recebem o toque (o `ui` e o "tocar em qualquer lugar" do slide de baixo não valem para
  // ele); a navegação parte do slide de BAIXO, como na pausa. Arestas passivas (`overlay` = o HUD).
  for (const [hudId, chapterIds] of model.hudSlides) {
    const hud = model.slides.get(hudId);
    if (!hud) continue;
    const lists = collectActionLists(hud, { tapAnywhere: false });
    for (const chapterId of chapterIds)
      for (const s of model.index.chapterSlides.get(chapterId) ?? []) {
        if (s === hudId || !showsHud(model, s)) continue;
        const mount: FlowEdge = { from: s, to: hudId, via: 'hud', conditional: false, overlay: hudId, passive: true };
        openers.add(mount);
        staticList.push(mount);
        addRequests(slideRequests(model, hudId, lists, mode, { base: s, overlay: hudId, hud: true }, null));
      }
  }

  // --- ponto fixo: lastViewed, volta do return, slide de pausa alcançado normalmente --------
  // Monotônico: arestas novas só aumentam alcançáveis, predecessores, regiões e o fluxo
  // principal. As iterações trabalham com adjacência por ÍNDICE (conjuntos); as `FlowEdge`
  // dinâmicas só são materializadas uma vez, no fim. O `fallback` do `return` (pilha vazia) não
  // precisa de iteração: é resolvido dentro da busca do fluxo principal.
  const returnBaseNormal = new Set<SlideId>();
  const ids = [...model.slides.keys()];
  const n = ids.length;
  const pos = new Map(ids.map((id, i) => [id, i]));
  const fixed = new IndexGraph(n);
  const fixedEdges = dedupe(staticList);
  const callEdges: FlowEdge[] = [];
  const addFixed = (e: FlowEdge): void => {
    if (!isSlideTarget(e.to)) return;
    const i = pos.get(e.from);
    const j = pos.get(e.to);
    if (i === undefined || j === undefined) return;
    const opener = openers.has(e);
    // F6: navegação de uma Regra do Capítulo ou do HUD é passiva só para "beco sem saída": na pilha, nas
    // regiões chamadas e no fluxo principal ela é navegação como a da pausa
    const sideNav = !opener && (e.rule !== undefined || (e.overlay !== undefined && model.hudSlides.has(e.overlay)));
    fixed.add(i, j, e, opener, sideNav);
    if (e.via === 'call') callEdges.push(e);
  };
  for (const e of fixedEdges) addFixed(e);
  const entryIdx = entries.map((s) => pos.get(s) as number);

  /** Destinos do `fallback` de cada `return` (pilha vazia), e por índice da base para a busca. */
  const fallbackOf = new Map<NavRequest, (SlideId | 'endShow')[]>();
  const fallbackIdx = new Array<number[] | undefined>(n);
  const addDynamic = (r: NavRequest): void => {
    if (r.action.do !== 'return') return;
    if (!r.overlay && r.rule === undefined) returnBaseNormal.add(r.base);
    if (r.action.fallback === 'none') return;
    const ts =
      model.conditional.size === 0
        ? [resolveSequential(model.index, r.base, 'next') ?? onEndTarget(model, r.base)].filter(
            (t): t is SlideId | 'endShow' => t !== null,
          )
        : sequentialTargets(model, r.base, 'next').targets;
    if (!ts.length) return;
    fallbackOf.set(r, ts);
    const i = pos.get(r.base);
    for (const t of ts) {
      const j = t === 'endShow' ? undefined : pos.get(t);
      if (i !== undefined && j !== undefined) (fallbackIdx[i] ??= []).push(j);
    }
  };
  for (const r of dynamicRequests) addDynamic(r);

  let pauseEdges: FlowEdge[] = [];
  let reach: Uint8Array = new Uint8Array(n);
  let main: Uint8Array = new Uint8Array(n);
  let normalEntered = new Set<SlideId>();
  let callers = new Map<SlideId, Set<SlideId>>();
  let regionIndex = new ReachIndex(ids, pos, []);
  let targets = new Map<NavRequest, DynamicTargets>();
  let previousCount = -1;
  let converged = false;
  let iterations = 0;
  const activePause = new Set<SlideId>();
  const pauseDynamic: NavRequest[] = [];

  while (iterations < maxIterations) {
    iterations++;
    // contribuição das voltas dinâmicas da iteração anterior (o fallback fica na busca)
    const dyn = new IndexGraph(n);
    for (const [r, ts] of targets) {
      const i = pos.get(r.base) as number;
      const lastViewed = r.action.do === 'lastViewed';
      for (const t of ts.dyn) {
        const j = pos.get(t);
        if (j === undefined) continue;
        // `lastViewed` segue o fluxo principal e a região (a pilha não muda — inclusive quando
        // pedido na pausa); a volta a um chamador, não. Nenhuma volta do `return` entra numa região.
        dyn.addRaw(i, j, { main: lastViewed, region: lastViewed, pred: true, clear: false });
      }
    }
    ({ reach, main } = flowSearch(n, entryIdx, fixed, dyn, fallbackIdx));
    // o `fallback` também entra no histórico (predecessor do destino)
    for (let v = 0; v < n; v++) if (main[v] === 1) for (const j of fallbackIdx[v] ?? []) put(dyn.preds, j, v);

    // predecessores ALCANÇÁVEIS (histórico; abrir a pausa não conta) e entrada normal. O próprio
    // slide nunca é `history[-2]`: o histórico não repete o slide atual (`enterSlide`), então um
    // laço `goto` para si mesmo não vira destino do `lastViewed`.
    const predsOf = (j: number): SlideId[] => {
      const out = new Set<SlideId>();
      for (const src of [fixed.preds[j], dyn.preds[j]])
        src?.forEach((i) => i !== j && reach[i] === 1 && out.add(ids[i] as SlideId));
      return [...out];
    };
    const hasReachablePred = (j: number): boolean => {
      for (const src of [fixed.preds[j], dyn.preds[j]]) if (src) for (const i of src) if (reach[i] === 1) return true;
      return false;
    };
    normalEntered = new Set(entries);
    for (let j = 0; j < n; j++) if (hasReachablePred(j)) normalEntered.add(ids[j] as SlideId);

    // slides de pausa também alcançados normalmente: ativam os pedidos normais deles
    let activated = false;
    for (const [pauseId, req] of pauseNormal)
      if (!activePause.has(pauseId) && normalEntered.has(pauseId)) {
        activePause.add(pauseId);
        activated = true;
        const more: FlowEdge[] = [...req.extra];
        for (const r of req.normal) {
          if (isDynamic(r)) {
            pauseDynamic.push(r);
            addDynamic(r);
          } else more.push(...staticEdges(model, r));
        }
        const added = dedupe(more);
        pauseEdges = [...pauseEdges, ...added];
        for (const e of added) addFixed(e);
      }

    // regiões chamadas (alcançabilidade de todos os chamados de uma vez)
    callers = new Map();
    for (const e of callEdges) {
      const i = pos.get(e.from);
      if (i === undefined || reach[i] !== 1 || !isSlideTarget(e.to)) continue;
      const set = callers.get(e.to);
      if (set) set.add(e.from);
      else callers.set(e.to, new Set([e.from]));
    }
    regionIndex = new ReachIndex(
      ids,
      pos,
      ids.map((_, v) => [...new Set([...(fixed.region[v] ?? []), ...(dyn.region[v] ?? [])])]),
    );

    // destinos dinâmicos; mesmo total = mesmos destinos (monotônico: destinos só aparecem)
    const nextTargets = new Map<NavRequest, DynamicTargets>();
    let count = 0;
    for (const r of [...dynamicRequests, ...pauseDynamic]) {
      const ts: DynamicTargets = { dyn: new Set() };
      const b = pos.get(r.base) as number;
      if (r.action.do === 'lastViewed') for (const p of predsOf(b)) ts.dyn.add(p);
      else if (r.action.do === 'return') {
        for (const [callee, cs] of callers) if (regionIndex.has(callee, r.base)) for (const c of cs) ts.dyn.add(c);
        // pilha vazia (base no fluxo principal): `fallback` (padrão `next`)
        const fb = fallbackOf.get(r);
        if (main[b] === 1 && fb !== undefined) ts.fallback = fb;
      }
      nextTargets.set(r, ts);
      count += ts.dyn.size + (ts.fallback?.length ?? 0);
    }
    const done = count === previousCount && !activated;
    targets = nextTargets;
    previousCount = count;
    if (done) {
      converged = true;
      break;
    }
  }

  // materializa as arestas dinâmicas. Dentro de um pedido os destinos já são únicos; repetição só
  // existe entre pedidos com a mesma origem (slide, ação, local, objeto, pausa) — só esses grupos
  // passam por deduplicação (milhões de arestas no pior caso: chave por aresta custava metade do tempo).
  // Arestas fixas e da pausa nunca são `lastViewed`/`return`: não colidem com as dinâmicas.
  const requestKey = (r: NavRequest): string =>
    JSON.stringify([r.base, r.action.do, r.site, r.objectId ?? '', r.overlay ?? '', r.rule ?? '']);
  const groupSize = new Map<string, number>();
  for (const r of targets.keys()) groupSize.set(requestKey(r), (groupSize.get(requestKey(r)) ?? 0) + 1);
  const groupSeen = new Map<string, Set<string>>();
  const dynamicEdges: FlowEdge[] = [];
  for (const [r, ts] of targets) {
    const all = new Set<SlideId | 'endShow'>(ts.dyn);
    for (const f of ts.fallback ?? []) all.add(f);
    const base: Omit<FlowEdge, 'to'> = {
      from: r.base,
      via: r.action.do,
      conditional: true,
      site: r.site,
      ...(r.objectId ? { objectId: r.objectId } : {}),
      ...(r.overlay ? { overlay: r.overlay } : {}),
      ...(r.rule !== undefined ? { rule: r.rule } : {}),
      ...(r.rule !== undefined || r.hud ? { passive: true } : {}),
    };
    const made: FlowEdge[] =
      all.size === 0
        ? [{ ...base, to: 'dynamic', passive: true }]
        : [...all].map((t) => ({ ...base, to: t, conditional: r.conditional || all.size > 1 }));
    const key = requestKey(r);
    if ((groupSize.get(key) ?? 0) < 2) {
      for (const e of made) dynamicEdges.push(e);
      continue;
    }
    const seen = groupSeen.get(key) ?? new Set<string>();
    groupSeen.set(key, seen);
    for (const e of made) {
      const k = `${e.to}|${e.conditional ? 1 : 0}|${e.passive ? 1 : 0}`;
      if (seen.has(k)) continue;
      seen.add(k);
      dynamicEdges.push(e);
    }
  }
  const edges = [...fixedEdges, ...pauseEdges, ...dynamicEdges];

  // saídas de cada slide para `stackCleared`: limpeza de pilha × saída que mantém o quadro
  const clearExit = new Set<SlideId>();
  const keepExit = new Set<SlideId>();
  for (const e of edges) {
    if (!isExitEdge(e)) continue;
    if (STACK_CLEARING.has(e.via)) clearExit.add(e.from);
    else if (e.to === 'endShow') keepExit.add(e.from);
  }

  const reachable = new Set<SlideId>();
  const mainFlow = new Set<SlideId>();
  for (let v = 0; v < n; v++) {
    if (reach[v] === 1) reachable.add(ids[v] as SlideId);
    if (main[v] === 1) mainFlow.add(ids[v] as SlideId);
  }
  const finalRegions = regionIndex;
  const calls: CallAnalysis = {
    callers,
    region: (callee) => finalRegions.members(callee),
    hasReturn: (callee) => finalRegions.find(callee, (s) => returnBaseNormal.has(s)) !== undefined,
    stackCleared: (callee) =>
      finalRegions.find(callee, (s) => clearExit.has(s)) !== undefined &&
      finalRegions.find(callee, (s) => keepExit.has(s)) === undefined,
    leak: (callee) => finalRegions.find(callee, (s) => s !== callee && mainFlow.has(s) && !returnBaseNormal.has(s)),
  };
  return {
    model,
    mode,
    edges,
    entries,
    reachable,
    mainFlow,
    normalEntered,
    calls,
    openers,
    shadowed: sink.shadowed,
    exitNavs: sink.exitNavs,
    inertNavs,
    completes,
    converged,
    iterations,
  };
}

/**
 * Busca em largura no produto (slide × "pilha possivelmente vazia"): `main` = alcançável com a
 * pilha vazia (entradas; destinos de arestas que limpam a pilha a partir de QUALQUER alcançável;
 * arestas do fluxo principal e o `fallback` do `return` a partir de `main`); `reach` = alcançável.
 */
function flowSearch(
  n: number,
  entries: readonly number[],
  fixed: IndexGraph,
  dyn: IndexGraph,
  fallbackIdx: readonly (readonly number[] | undefined)[],
): { reach: Uint8Array; main: Uint8Array } {
  const reach = new Uint8Array(n);
  const main = new Uint8Array(n);
  const queue: number[] = [];
  const visitReach = (w: number): void => {
    if (reach[w] === 1) return;
    reach[w] = 1;
    queue.push(w * 2);
  };
  const visitMain = (w: number): void => {
    if (main[w] !== 1) {
      main[w] = 1;
      queue.push(w * 2 + 1);
    }
    visitReach(w);
  };
  for (const e of entries) visitMain(e);
  for (let k = 0; k < queue.length; k++) {
    const code = queue[k] as number;
    const v = code >> 1;
    if ((code & 1) === 1) {
      fixed.main[v]?.forEach(visitMain);
      dyn.main[v]?.forEach(visitMain);
      fallbackIdx[v]?.forEach(visitMain);
    } else {
      fixed.all[v]?.forEach(visitReach);
      dyn.all[v]?.forEach(visitReach);
      fixed.clear[v]?.forEach(visitMain);
    }
  }
  return { reach, main };
}

/**
 * Adjacência por índice para o ponto fixo: `all` (alcançáveis), `main` (fluxo principal: sem `call`
 * nem `return` fixos — as voltas dinâmicas decidem caso a caso), `clear` (arestas que limpam a
 * pilha: o destino entra no fluxo principal), `region` (regiões chamadas: sem as passivas — entre
 * elas a ABERTURA da pausa — e sem as que encerram a região; a navegação feita NA pausa conta) e
 * `preds` (predecessores de histórico: sem as aberturas da pausa).
 */
class IndexGraph {
  readonly all: (Set<number> | undefined)[];
  readonly main: (Set<number> | undefined)[];
  readonly clear: (Set<number> | undefined)[];
  readonly region: (Set<number> | undefined)[];
  readonly preds: (Set<number> | undefined)[];

  constructor(n: number) {
    this.all = new Array<Set<number> | undefined>(n);
    this.main = new Array<Set<number> | undefined>(n);
    this.clear = new Array<Set<number> | undefined>(n);
    this.region = new Array<Set<number> | undefined>(n);
    this.preds = new Array<Set<number> | undefined>(n);
  }

  /**
   * `sideNav` (F6): navegação de uma Regra do Capítulo ou do HUD — passiva só para "beco sem saída"; aqui
   * conta como navegação (região, limpeza de pilha), como a feita na pausa.
   */
  add(i: number, j: number, e: FlowEdge, opener: boolean, sideNav = false): void {
    const passive = e.passive === true && !sideNav;
    this.addRaw(i, j, {
      main: e.via !== 'call' && e.via !== 'return',
      region: !passive && !REGION_STOP.has(e.via),
      pred: !opener,
      clear: !passive && CLEARS_TO_SLIDE.has(e.via),
    });
  }

  addRaw(i: number, j: number, kinds: { main: boolean; region: boolean; pred: boolean; clear: boolean }): void {
    put(this.all, i, j);
    if (kinds.main) put(this.main, i, j);
    if (kinds.region) put(this.region, i, j);
    if (kinds.pred) put(this.preds, j, i);
    if (kinds.clear) put(this.clear, i, j);
  }
}

function put(sets: (Set<number> | undefined)[], i: number, j: number): void {
  const s = sets[i];
  if (s) s.add(j);
  else sets[i] = new Set([j]);
}

function dedupe(edges: readonly FlowEdge[]): FlowEdge[] {
  const seen = new Set<string>();
  const out: FlowEdge[] = [];
  for (const e of edges) {
    const k = edgeKey(e);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

/** Arestas que contam como SAÍDA de jogo de um slide (sem pausa nem arestas passivas). */
export function isExitEdge(e: FlowEdge): boolean {
  return e.overlay === undefined && e.passive !== true;
}

/** `via` de navegação sequencial (para `flow.hiddenOnlyByNext`). */
export function isSequentialVia(via: FlowEdge['via']): boolean {
  return via === 'auto' || via === 'tap' || SEQUENTIAL.has(via as 'next');
}

/** Grafo de fluxo do projeto (ver o topo do arquivo para a semântica de cada aresta). */
export function buildFlowGraph(project: Project, sections: readonly SectionFile[], opts: FlowOptions = {}): FlowGraph {
  const a = analyzeFlow(buildModel(project, sections), opts);
  return {
    slides: a.model.slides,
    edges: a.edges,
    entries: a.entries,
    reachable: a.reachable,
    index: a.model.index,
  };
}
