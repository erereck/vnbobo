/**
 * Checagens de FLUXO sobre a análise do grafo: inalcançáveis, becos sem saída, links mortos,
 * ocultos só por "próximo", `call` sem `return`, navegação em `onExit`, navegação anulada.
 */
import {
  forEachAction,
  forEachChapterAction,
  forEachReference,
  resolveSequential,
  type Action,
  type ChapterId,
  type FlowSummary,
  type ObjectId,
  type SlideId,
} from '@vnbobo/format';
import { VERIFY_CONFIG, VERIFY_CODES } from './config.ts';
import {
  describeNav as describe,
  isExitEdge,
  isSequentialVia,
  skipAllConditional,
  type FlowAnalysis,
} from './graph.ts';
import { chapterOf, isOverlaySlide } from './model.ts';
import type { FlowEdge, UnreachableCause, VerifyCode, VerifyIssue } from './types.ts';

function issue(
  code: VerifyCode,
  message: string,
  at: { slideId?: SlideId; objectId?: ObjectId | undefined; path?: string } = {},
  severity = VERIFY_CODES[code].severity,
): VerifyIssue {
  return {
    code,
    severity,
    message,
    ...(at.slideId !== undefined ? { slideId: at.slideId } : {}),
    ...(at.objectId !== undefined ? { objectId: at.objectId } : {}),
    ...(at.path !== undefined ? { path: at.path } : {}),
  };
}

function listIds(ids: readonly string[]): string {
  const max = VERIFY_CONFIG.maxListedInMessage;
  return ids.length <= max ? ids.join(', ') : `${ids.slice(0, max).join(', ')} e mais ${ids.length - max}`;
}

/**
 * Slides "só sobreposição": o `pauseSlide` aberto apenas como sobreposição (e, F6, o slide do HUD só
 * montado sobre os outros) não é checado como slide normal.
 */
function overlayOnly(a: FlowAnalysis, s: SlideId): boolean {
  return isOverlaySlide(a.model, s) && !a.normalEntered.has(s);
}

export interface DeadLink {
  from: SlideId;
  objectId?: ObjectId;
  target: string;
}

/**
 * Links mortos: ações (`goto`, `call`, `randomGoto`, `gameOver.slide`, `checkpoint`) para slide
 * inexistente e `startChapter`/`newGame` para capítulo inexistente — inclusive em `onExit`, nos
 * temporizadores e regras do slide e (F6) nas Regras do Capítulo. A conferência final passa por
 * `forEachReference` (a lista única de "onde há ID").
 */
export function checkDeadLinks(a: FlowAnalysis): { issues: VerifyIssue[]; links: DeadLink[]; rules: VerifyIssue[] } {
  const { model } = a;
  const issues: VerifyIssue[] = [];
  const links: DeadLink[] = [];
  const report = (from: SlideId, target: string, what: string, where: string, objectId?: ObjectId): void => {
    links.push({ from, target, ...(objectId !== undefined ? { objectId } : {}) });
    issues.push(issue('flow.deadLink', `${what} inexistente: ${target} (${where})`, { slideId: from, objectId }));
  };
  for (const [id, slide] of model.slides) {
    const reported = new Map<string, number>();
    const slideRef = (target: SlideId, where: string, objectId?: ObjectId): void => {
      if (model.slides.has(target)) return;
      reported.set(target, (reported.get(target) ?? 0) + 1);
      report(id, target, 'slide', where, objectId);
    };
    forEachAction(slide, (act, site) => {
      for (const t of actionTargets(act)) {
        const where = `${site.where} > ${act.do}${t.field}`;
        if (t.what === 'slide') slideRef(t.target, where, site.objectId);
        else if (!model.chapters.has(t.target)) report(id, t.target, 'capítulo', where, site.objectId);
      }
    });
    if (slide.module?.checkpoint !== undefined) slideRef(slide.module.checkpoint, 'module.checkpoint');
    if (slide.challenge?.checkpoint !== undefined) slideRef(slide.challenge.checkpoint, 'challenge.checkpoint');
    // conferência pela lista única de referências (pega o que um tipo novo de ação trouxer)
    const refs = new Map<string, { count: number; where: string }>();
    forEachReference(slide, (ref) => {
      if (ref.kind !== 'slide' || ref.definition || model.slides.has(ref.id)) return;
      const r = refs.get(ref.id);
      refs.set(ref.id, { count: (r?.count ?? 0) + 1, where: r?.where ?? ref.where });
    });
    for (const [target, r] of refs)
      for (let i = reported.get(target) ?? 0; i < r.count; i++) report(id, target, 'slide', r.where);
  }
  // F6: Regras do Capítulo (os mesmos destinos dos temporizadores e regras do slide). Não têm slide de origem: o
  // achado sai sem slide, com "… do capítulo X" (como o `flow.navShadowed` da regra), à parte (`rules`: `issues`
  // e `links` andam juntos, índice a índice) e FORA de `summary.deadLinks` (`FlowSummary.deadLinks[].from` é um
  // SlideId do formato) — correção final da L03
  const rules: VerifyIssue[] = [];
  for (const ch of model.project.chapters)
    forEachChapterAction(ch, (act, site) => {
      for (const t of actionTargets(act)) {
        if (t.what === 'slide' ? model.slides.has(t.target) : model.chapters.has(t.target)) continue;
        rules.push(
          issue(
            'flow.deadLink',
            `${t.what} inexistente: ${t.target} (${site.where} > ${act.do}${t.field} do capítulo ${ch.id})`,
          ),
        );
      }
    });
  return { issues, links, rules };
}

/**
 * Destinos de uma ação que precisam existir: slides (`goto`, `call`, `randomGoto`, `gameOver.slide`, o
 * `checkpoint` de `startModule`/`challenge`) e capítulos (`startChapter`/`newGame`).
 */
function actionTargets(act: Action): { what: 'slide' | 'capítulo'; target: string; field: string }[] {
  switch (act.do) {
    case 'goto':
    case 'call':
      return [{ what: 'slide', target: act.slide, field: '' }];
    case 'randomGoto':
      return act.slides.map((s) => ({ what: 'slide', target: s, field: '' }));
    case 'gameOver':
      return act.slide !== undefined ? [{ what: 'slide', target: act.slide, field: '' }] : [];
    case 'startModule':
    case 'challenge':
      return act.checkpoint !== undefined ? [{ what: 'slide', target: act.checkpoint, field: '.checkpoint' }] : [];
    case 'startChapter':
    case 'newGame':
      return act.chapter !== undefined ? [{ what: 'capítulo', target: act.chapter, field: '' }] : [];
    default:
      return [];
  }
}

/** Todas as checagens de fluxo (menos links mortos, que `checkDeadLinks` faz). */
export function checkFlow(a: FlowAnalysis): { issues: VerifyIssue[]; deadEnds: SlideId[]; unreachable: SlideId[] } {
  const { model } = a;
  const issues: VerifyIssue[] = [];
  const outEdges = new Map<SlideId, FlowEdge[]>();
  const inEdges = new Map<SlideId, FlowEdge[]>();
  for (const e of a.edges) {
    pushTo(outEdges, e.from, e);
    if (e.to !== 'endShow' && e.to !== 'dynamic' && !a.openers.has(e) && a.reachable.has(e.from))
      pushTo(inEdges, e.to, e);
  }

  if (!a.converged)
    issues.push(
      issue(
        'flow.incomplete',
        `o ponto fixo do grafo não convergiu em ${a.iterations} iterações (lastViewed/return): inalcançáveis e becos sem saída podem ser falsos — aumente VERIFY_CONFIG.maxFixedPointIterations`,
      ),
    );

  const unreachable: SlideId[] = [];
  const deadEnds: SlideId[] = [];
  const entries = new Set(a.entries);
  const causes = unreachableCauses(a, outEdges);
  for (const [id, slide] of model.slides) {
    if (!a.reachable.has(id)) {
      unreachable.push(id);
      const cause = slide.hidden ? undefined : causes.get(id);
      const found = issue(
        'flow.unreachable',
        slide.hidden
          ? `slide oculto inalcançável (rascunho?): nenhuma ação leva a ${id}`
          : `slide inalcançável: nenhum caminho a partir das entradas leva a ${id}${cause ? ` — ${causeText(cause)}` : ''}`,
        { slideId: id },
        slide.hidden ? 'info' : 'warn',
      );
      issues.push(cause ? { ...found, cause } : found);
      continue;
    }
    if (overlayOnly(a, id)) continue;
    const exits = (outEdges.get(id) ?? []).filter(isExitEdge);
    if (exits.length === 0) {
      deadEnds.push(id);
      issues.push(
        issue('flow.deadEnd', `beco sem saída: ${id} não tem navegação de jogo (só a pausa tira o jogador dali)`, {
          slideId: id,
        }),
      );
    }
    if (slide.hidden && !entries.has(id)) {
      const incoming = inEdges.get(id) ?? [];
      if (incoming.length > 0 && incoming.every((e) => isSequentialVia(e.via))) {
        const from = [...new Set(incoming.map((e) => e.from))];
        issues.push(
          issue(
            'flow.hiddenOnlyByNext',
            `slide oculto alcançado só por "próximo" a partir de ${listIds(from)} (oculto → seguinte, DECISOES #18b)`,
            { slideId: id },
          ),
        );
      }
    }
  }

  // call sem return
  const { calls } = a;
  for (const callee of [...calls.callers.keys()].sort((x, y) => order(a, x) - order(a, y))) {
    const callerIds = [...(calls.callers.get(callee) ?? [])].sort((x, y) => order(a, x) - order(a, y));
    // sem return: só é aviso se a região pode sair mantendo o quadro (sair SÓ por gameOver/newGame/
    // startChapter/load/retry limpa a pilha — FORMATO §8.2)
    if (!calls.hasReturn(callee) && !calls.stackCleared(callee)) {
      issues.push(
        issue(
          'flow.callWithoutReturn',
          `${callee} é chamado (call) por ${listIds(callerIds)}, mas a região chamada (${calls.region(callee).length} slide(s)) nunca executa return: o quadro fica na pilha`,
          { slideId: callee },
        ),
      );
      continue;
    }
    if (a.mainFlow.has(callee)) continue; // também entra sem call: não dá para separar a região
    const leak = calls.leak(callee);
    if (leak !== undefined)
      issues.push(
        issue(
          'flow.callWithoutReturn',
          `a região chamada a partir de ${listIds(callerIds)} (início ${callee}) chega a ${leak}, do fluxo principal, sem return: o quadro fica na pilha`,
          { slideId: callee },
        ),
      );
  }

  for (const n of a.exitNavs)
    issues.push(
      issue('flow.navInOnExit', `navegação "${describe(n.action)}" dentro de onExit é ignorada pelo runtime`, {
        slideId: n.slide,
      }),
    );
  for (const s of a.shadowed)
    issues.push(
      issue(
        'flow.navShadowed',
        `navegação "${describe(s.action)}" (${s.site}${s.chapter !== undefined ? ` do capítulo ${s.chapter}` : ''}) nunca vale: uma navegação incondicional depois, na mesma lista, vence`,
        { ...(s.slide !== undefined ? { slideId: s.slide } : {}), objectId: s.objectId },
      ),
    );
  for (const n of a.inertNavs) {
    const what =
      n.site === 'slide.input.confirm'
        ? 'input.confirm é ignorado num slide tapAnywhere (Enter/Espaço vão para o toque)'
        : 'clique sem ui num slide tapAnywhere vira "tocar em qualquer lugar"';
    issues.push(
      issue(
        'flow.inertNav',
        `${what}: ${n.lost.map((l) => `"${l}"`).join(', ')} nunca acontece (o toque leva a ${n.tap.length > 0 ? listIds(n.tap) : 'nenhum destino'}); marque ui: true se o botão deve funcionar`,
        { slideId: n.slide, objectId: n.objectId },
      ),
    );
  }
  return { issues, deadEnds, unreachable };
}

/**
 * W17 (erick-08): a CAUSA de cada sequência de slides VISÍVEIS inalcançáveis, quando dá para apontar o lugar da
 * correção. Na ordem do capítulo, sem os ocultos (o que o "Próximo" percorre — `resolveSequential`), uma sequência
 * máxima de inalcançáveis vem depois de um slide ALCANÇÁVEL que nunca segue para ela: as saídas dele terminam o
 * jogo (`endsGame` — ex.: o último slide importado, "Ao tocar: Concluir o capítulo + Finalizar apresentação", e os
 * slides acrescentados depois dele), vão sempre para outros slides (`jumpsAway`), só para um lugar que o jogo decide
 * na hora (`jumpsDynamic` — "Tentar de novo" volta ao checkpoint) ou não existem (`deadEnd`). Sem causa: a sequência
 * no começo do capítulo (o `start` de todo capítulo é entrada — ela fica antes dele) e a que vem depois de um slide
 * que só existe como sobreposição (a pausa, o HUD: o avanço dele não roda).
 */
function unreachableCauses(
  a: FlowAnalysis,
  outEdges: ReadonlyMap<SlideId, FlowEdge[]>,
): Map<SlideId, UnreachableCause> {
  const out = new Map<SlideId, UnreachableCause>();
  const { index } = a.model;
  for (const [chapter, list] of index.chapterSlides) {
    const shown = list.filter((s) => !index.hidden.has(s));
    for (let i = 0; i < shown.length;) {
      if (a.reachable.has(shown[i] as SlideId)) {
        i++;
        continue;
      }
      let j = i;
      while (j < shown.length && !a.reachable.has(shown[j] as SlideId)) j++;
      const run = shown.slice(i, j);
      const before = i > 0 ? (shown[i - 1] as SlideId) : undefined;
      let cause: UnreachableCause | undefined;
      if (before !== undefined && !overlayOnly(a, before)) {
        const exits = (outEdges.get(before) ?? []).filter(isExitEdge);
        const described = exits.map((e) => ({
          via: e.via,
          ...(e.site !== undefined ? { site: e.site } : {}),
          to: e.to,
        }));
        const to = [...new Set(exits.flatMap((e) => (e.to === 'endShow' || e.to === 'dynamic' ? [] : [e.to])))].sort(
          (x, y) => order(a, x) - order(a, y),
        );
        cause =
          exits.length === 0
            ? { kind: 'deadEnd', slideId: before, chapter, run, exits: described }
            : to.length > 0
              ? { kind: 'jumpsAway', slideId: before, chapter, run, exits: described, to }
              : exits.some(isDynamicJump)
                ? { kind: 'jumpsDynamic', slideId: before, chapter, run, exits: described }
                : { kind: 'endsGame', slideId: before, chapter, run, exits: described };
      }
      if (cause) for (const s of run) out.set(s, cause);
      i = j;
    }
  }
  return out;
}

/**
 * Saídas `dynamic` que TERMINAM o jogo (a tela de fim de jogo sem slide, Carregar e o menu Carregar): o jogador sai
 * do fluxo do slide. As outras `dynamic` (`retry` → o checkpoint, "Continuar" do `startChapter` → onde o save parou)
 * continuam o jogo num lugar que ele decide na hora (W17, erick-08: antes contavam como "termina o jogo").
 */
const ENDING_DYNAMIC_VIA = new Set<FlowEdge['via']>(['gameOver', 'load', 'menu']);

function isDynamicJump(e: { readonly to: FlowEdge['to']; readonly via: FlowEdge['via'] }): boolean {
  return e.to === 'dynamic' && !ENDING_DYNAMIC_VIA.has(e.via);
}

/** A causa no texto do achado (o editor mostra a sua frase; a CLI e o relatório, esta). */
function causeText(cause: UnreachableCause): string {
  const rest =
    cause.run.length === 1 ? 'para ele' : `para os ${cause.run.length} slides a partir dele (${listIds(cause.run)})`;
  const label = (e: UnreachableCause['exits'][number]): string =>
    e.site !== undefined ? `${e.via} em ${e.site}` : e.via;
  const exits = [...new Set(cause.exits.map(label))];
  const dynamic = [...new Set(cause.exits.filter(isDynamicJump).map(label))];
  const at = cause.slideId;
  switch (cause.kind) {
    case 'deadEnd':
      return `${at}, o slide antes, não tem saída e não segue ${rest}`;
    case 'endsGame':
      return `${at}, o slide antes, termina o jogo (${exits.join(', ')}) e não segue ${rest}`;
    case 'jumpsDynamic':
      return `${at}, o slide antes, só vai para um lugar que o jogo decide na hora (${dynamic.join(', ')}) e não segue ${rest}`;
    case 'jumpsAway':
      return `${at}, o slide antes, sempre vai para ${listIds(cause.to ?? [])}${dynamic.length ? ` ou para um lugar que o jogo decide na hora (${dynamic.join(', ')})` : ''} e não segue ${rest}`;
  }
}

/** `via` do avanço sequencial que pode passar do último slide (→ `Chapter.onEnd`). */
const END_VIA = new Set<FlowEdge['via']>(['next', 'auto', 'tap']);

/**
 * Capítulos cujo FIM é alcançável (análise §4.6: "do início até CAPÍTULO CONCLUÍDO"): algum slide
 * ALCANÇÁVEL conclui o capítulo (`completeChapter`) ou sai pelo fim sequencial do capítulo
 * (`next`/auto-avanço/toque no último slide → `Chapter.onEnd`). Navegação feita na pausa não conta.
 */
export function chapterEndsReached(a: FlowAnalysis): Set<ChapterId> {
  const out = new Set<ChapterId>();
  for (const [s, chapters] of a.completes) if (a.reachable.has(s)) for (const c of chapters) out.add(c);
  for (const e of a.edges) {
    if (e.overlay !== undefined || !END_VIA.has(e.via) || !a.reachable.has(e.from)) continue;
    // F6: com as condições de sequência falsas o `next` pode passar do último slide (→ `Chapter.onEnd`)
    const opts = a.model.conditional.size ? { skip: skipAllConditional(a.model) } : {};
    if (resolveSequential(a.model.index, e.from, 'next', opts) !== null) continue;
    const ch = chapterOf(a.model, e.from);
    if (ch) out.add(ch.id);
  }
  return out;
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function order(a: FlowAnalysis, s: SlideId): number {
  return a.model.order.get(s) ?? Number.MAX_SAFE_INTEGER;
}

/** Resumo para `ImportReport.flow`. */
export function flowSummary(
  a: FlowAnalysis,
  flow: { deadEnds: SlideId[]; unreachable: SlideId[] },
  links: readonly DeadLink[],
  generatedAt: string,
): FlowSummary {
  return {
    generatedAt,
    reachable: a.reachable.size,
    unreachable: flow.unreachable,
    deadEnds: flow.deadEnds,
    deadLinks: links.map((l) => ({ ...l })),
  };
}
