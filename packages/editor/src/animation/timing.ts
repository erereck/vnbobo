/**
 * TEMPOS do Painel de Animação (docs/EDITOR.md §10; dono: E10) — PURO (sem DOM).
 *
 * O formato guarda o início ABSOLUTO de cada efeito desde o início do grupo (`Effect.delay`, FORMATO
 * §7: o PowerPoint já grava os "Após o Anterior" calculados). O painel mostra o que o PowerPoint
 * mostra: Iniciar (Ao Clicar / Com o Anterior / Após o Anterior), Duração e **Atraso RELATIVO**. A
 * ponte é a regra dos "aglomerados" do PowerPoint (o `p:par` de cada "Após o Anterior" no XML):
 *
 * - um grupo é uma lista de aglomerados; o 1º efeito abre o 1º; cada "Após o Anterior" abre um novo,
 *   que começa no FIM do anterior; "Com o Anterior" entra no aglomerado de quem vem antes;
 * - início absoluto = início do aglomerado + Atraso; fim do aglomerado = o maior fim dos efeitos
 *   dele (início + duração do efeito);
 * - a duração de um efeito no grupo (`effectSpan`) é a que o RUNTIME conta para o fim do grupo
 *   (`compileTimeline`: iteração por letra/palavra com as partes do texto, repetição, ida e volta,
 *   velocidade) — a referência, não uma conta reescrita. Diferença medida: um efeito com repetição
 *   INFINITA conta UMA volta (o PowerPoint grava o "Após o Anterior" seguinte assim: menu.s259, 1.500 +
 *   8.000 = 9.500 ms); para o fim do grupo o runtime não o conta.
 *
 * `relativeDelays` (absoluto → relativo) e `relayoutGroup` (relativo → absoluto) são inversas:
 * `relayoutGroup(g, relativeDelays(g))` devolve `g`. Conferido contra o XML do PowerPoint em todos os
 * grupos do ep3 (`test/anim-timing.test.ts`, `skipIf`).
 *
 * O resto: referências estáveis a efeitos dentro do slide (`EffectRef`: sequência + posição) e o
 * MODELO de edição de uma sequência (`SeqItem`): os comandos achatam os grupos, mexem nos itens
 * (início, ordem, atraso) e reagrupam (`fromItems`) — cada "Ao Clicar" abre um grupo `click`.
 */
import type { Effect, EffectGroup, Ms, Slide, Timeline } from '@vnbobo/format';
import { compileTimeline } from '@vnbobo/runtime/core';

/** Sequência principal (`timeline.main`) nas referências; `0..n` = sequência interativa n. */
export const MAIN_SEQ = -1;

/** Um efeito do slide: sequência (`MAIN_SEQ` ou o índice da interativa) + posição achatada nela. */
export interface EffectRef {
  readonly seq: number;
  readonly index: number;
}

export const sameRef = (a: EffectRef, b: EffectRef): boolean => a.seq === b.seq && a.index === b.index;

/** Grupos de uma sequência (`null` se não existe). */
export function sequenceGroups(tl: Timeline | undefined, seq: number): readonly EffectGroup[] | null {
  if (!tl) return null;
  if (seq === MAIN_SEQ) return tl.main;
  return tl.interactive?.[seq]?.groups ?? null;
}

/** Um efeito com o lugar dele (para o painel). */
export interface FlatEffect {
  readonly ref: EffectRef;
  /** Grupo na sequência e posição no grupo. */
  readonly group: number;
  readonly pos: number;
  readonly trigger: EffectGroup['trigger'];
  readonly effect: Effect;
}

/** Efeitos de UMA sequência, achatados na ordem. */
export function flattenSequence(tl: Timeline | undefined, seq: number): FlatEffect[] {
  const groups = sequenceGroups(tl, seq) ?? [];
  const out: FlatEffect[] = [];
  groups.forEach((g, group) =>
    g.effects.forEach((effect, pos) =>
      out.push({ ref: { seq, index: out.length }, group, pos, trigger: g.trigger, effect }),
    ),
  );
  return out;
}

/** Todos os efeitos do slide: a sequência principal e depois cada interativa. */
export function allEffects(tl: Timeline | undefined): FlatEffect[] {
  if (!tl) return [];
  const out = flattenSequence(tl, MAIN_SEQ);
  (tl.interactive ?? []).forEach((_, k) => out.push(...flattenSequence(tl, k)));
  return out;
}

export function effectAt(tl: Timeline | undefined, ref: EffectRef): Effect | null {
  return flattenSequence(tl, ref.seq)[ref.index]?.effect ?? null;
}

// ---------------------------------------------------------------------------
// Duração de um efeito no grupo (a do runtime)
// ---------------------------------------------------------------------------

export type SpanOf = (e: Effect) => Ms;

const spanMemo = new WeakMap<Slide, WeakMap<Effect, Ms>>();

/**
 * Duração de cada efeito NO GRUPO (do início dele ao fim), pela conta do runtime: o slide é compilado
 * só com o efeito (atraso 0) e `CompiledGroup.end` dá o fim. As partes de texto (letras/palavras) vêm
 * do próprio slide (`iterationUnits`, como o render divide). Repetição infinita do efeito = UMA volta
 * (a conta do PowerPoint para o "Após o Anterior"; ver o topo). Memoizado por slide e efeito (os dois
 * são imutáveis).
 */
export function spanFor(slide: Slide): SpanOf {
  let memo = spanMemo.get(slide);
  if (!memo) {
    memo = new WeakMap();
    spanMemo.set(slide, memo);
  }
  const m = memo;
  return (e) => {
    const hit = m.get(e);
    if (hit !== undefined) return hit;
    const once: Effect = { ...e, delay: 0 };
    if (once.repeat === 'indefinite') delete once.repeat;
    const solo: Slide = { ...slide, timeline: { main: [{ trigger: 'auto', effects: [once] }] } };
    const end = compileTimeline(solo, () => null).main[0]?.end ?? 0;
    m.set(e, end);
    return end;
  };
}

/** Abre um aglomerado novo? (o 1º efeito e cada "Após o Anterior"; "Ao Clicar" no meio, idem). */
const opensCluster = (e: Effect, i: number): boolean => i === 0 || e.start === 'after' || e.start === 'click';

/**
 * Atrasos RELATIVOS (o "Atraso" do PowerPoint) dos efeitos de um grupo, a partir dos absolutos
 * gravados. Dado coerente dá atrasos ≥ 0; dado incoerente pode dar negativo (preservado: a volta
 * por `relayoutGroup` reproduz o gravado).
 */
export function relativeDelays(effects: readonly Effect[], span: SpanOf): number[] {
  const rel: number[] = [];
  let start = 0;
  let end = 0;
  effects.forEach((e, i) => {
    if (opensCluster(e, i)) {
      start = i === 0 ? 0 : end;
      end = start;
    }
    rel.push(e.delay - start);
    end = Math.max(end, e.delay + span(e));
  });
  return rel;
}

/**
 * Absolutos a partir do Iniciar, do Atraso relativo (`rel`) e da duração de cada efeito — o que o
 * PowerPoint grava. Devolve o grupo com os `delay` refeitos (efeito que não mudou = mesmo objeto).
 * Início absoluto nunca é negativo (o formato não aceita).
 */
export function relayoutGroup(group: EffectGroup, rel: readonly number[], span: SpanOf): EffectGroup {
  let start = 0;
  let end = 0;
  let changed = false;
  const effects = group.effects.map((e, i) => {
    if (opensCluster(e, i)) {
      start = i === 0 ? 0 : end;
      end = start;
    }
    const delay = Math.max(0, start + (rel[i] ?? 0));
    const next = delay === e.delay ? e : { ...e, delay };
    if (next !== e) changed = true;
    end = Math.max(end, delay + span(next));
    return next;
  });
  return changed ? { ...group, effects } : group;
}

/** Fim de um grupo (ms desde o início dele) — o maior fim dos efeitos. */
export function groupEnd(group: EffectGroup, span: SpanOf): Ms {
  return group.effects.reduce((m, e) => Math.max(m, e.delay + span(e)), 0);
}

// ---------------------------------------------------------------------------
// Modelo de edição de uma sequência
// ---------------------------------------------------------------------------

/** Um efeito na edição: o efeito (com o Iniciar normalizado), o Atraso relativo e se abre grupo automático. */
export interface SeqItem {
  effect: Effect;
  rel: number;
  /** Abre um grupo AUTOMÁTICO que não é o 1º (encadeado depois do anterior — raro; preservado). */
  lead: boolean;
}

/**
 * Achata os grupos de uma sequência em itens. O gatilho do grupo é a verdade do runtime: o 1º efeito
 * de um grupo `click` fica "Ao Clicar"; o 1º do grupo automático, e qualquer outro, não.
 */
export function toItems(groups: readonly EffectGroup[], span: SpanOf, interactive: boolean): SeqItem[] {
  const out: SeqItem[] = [];
  groups.forEach((g, gi) => {
    const rel = relativeDelays(g.effects, span);
    g.effects.forEach((e, i) => {
      let start = e.start;
      if (i === 0) {
        if (g.trigger === 'click' || interactive) start = 'click';
        else if (start === 'click') start = 'with';
      } else if (start === 'click') start = 'with';
      out.push({
        effect: start === e.start ? e : { ...e, start },
        rel: rel[i] ?? 0,
        lead: i === 0 && gi > 0 && g.trigger === 'auto' && !interactive,
      });
    });
  });
  return out;
}

/**
 * Reagrupa os itens (cada "Ao Clicar" abre um grupo `click`; o 1º item abre o 1º grupo — automático
 * se não for "Ao Clicar"; numa sequência interativa todo grupo é um clique no gatilho) e refaz os
 * absolutos de cada grupo com os Atrasos dos itens.
 */
export function fromItems(items: readonly SeqItem[], span: SpanOf, interactive: boolean): EffectGroup[] {
  const groups: { trigger: EffectGroup['trigger']; effects: Effect[]; rel: number[] }[] = [];
  items.forEach((it, i) => {
    let e = it.effect;
    const opens = i === 0 || e.start === 'click' || (it.lead && e.start !== 'with');
    if (opens) {
      const trigger: EffectGroup['trigger'] = interactive || e.start === 'click' ? 'click' : 'auto';
      if (trigger === 'click' && e.start !== 'click') e = { ...e, start: 'click' };
      groups.push({ trigger, effects: [e], rel: [it.rel] });
    } else {
      const g = groups[groups.length - 1] as (typeof groups)[number];
      g.effects.push(e);
      g.rel.push(it.rel);
    }
  });
  return groups.map((g) => relayoutGroup({ trigger: g.trigger, effects: g.effects }, g.rel, span));
}

/** Instantes (ms desde o início da timeline principal) de cada efeito, com os grupos tocados um atrás do outro. */
export interface EffectTiming {
  readonly ref: EffectRef;
  /** Início e fim absolutos na prévia (grupos encadeados, como o Reproduzir). */
  readonly start: Ms;
  readonly end: Ms;
  /** Atraso relativo (PowerPoint). */
  readonly rel: number;
  readonly span: Ms;
}

/** Tempos de uma sequência para o painel (a barra de cada efeito) — grupos em fila. */
export function sequenceTimings(groups: readonly EffectGroup[], seq: number, span: SpanOf): EffectTiming[] {
  const out: EffectTiming[] = [];
  let offset = 0;
  for (const g of groups) {
    const rel = relativeDelays(g.effects, span);
    g.effects.forEach((e, i) => {
      const s = span(e);
      out.push({
        ref: { seq, index: out.length },
        start: offset + e.delay,
        end: offset + e.delay + s,
        rel: rel[i] ?? 0,
        span: s,
      });
    });
    offset += groupEnd(g, span);
  }
  return out;
}
