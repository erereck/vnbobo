/**
 * MODELO da lógica de um slide/objeto para a interface (dono: L06 — PLANO_F6 L06; F6_DESENHO §D3.2, §D5.3–§D5.7).
 * PURO (sem DOM):
 *
 * - **"Avançar após N s para: [Próximo slide | Slide… | Fazer ações…]"** — um controle só para os dois formatos que
 *   coexistem no JSON: "Próximo slide" é o `advance.afterMs` de hoje; "Slide…"/"Fazer ações…" são o 1º temporizador
 *   SEM `repeat` nem `when` quando não há `afterMs` (`advanceTimerOf`). Os demais temporizadores ficam nas Regras do
 *   Slide (`slideRules`) — o "Após" delas grava `repeat: false` e nunca "pula" para o controle (`keepAsRules`).
 * - Os SELOS do slide (ƒ objeto com condição, ⏱ temporizador, ↷ "Mostrar na sequência só quando…", ⛔ "Só deixar
 *   avançar quando…", ✦ Regras do Slide) com a frase de cada um (`slideLogicBadge`).
 * - As frases das condições de um objeto (`objectLogicPhrases`).
 *
 * Campos de SLIDE da F6 não são herdados (FORMATO §5.3): leia o slide CRU (`rawSlide`).
 */
import {
  resolveSequential,
  type Action,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
  type SlideTimer,
  type Watch,
} from '@vnbobo/format';
import { slidePhrase } from '../actions/context.ts';
import { advanceTimerOf, keepAsRules } from '../doc/commands/logic.ts';
import { docIndex, placeOf, type EditorDoc } from '../doc/model.ts';
import { rawSlide, walkObjects, type ReadonlyObject } from '../doc/slide-view.ts';
import { conditionPhrase, seconds, timerPhrase, watchPhrase } from './phrases.ts';

// ---------------------------------------------------------------------------------------------
// "Avançar após N s para:"
// ---------------------------------------------------------------------------------------------

export { advanceTimerOf, keepAsRules };

/** O que o controle mostra. */
export type AdvanceTarget =
  | { readonly kind: 'none' }
  | { readonly kind: 'next'; readonly ms: number }
  | { readonly kind: 'slide'; readonly ms: number; readonly slide: SlideId; readonly timer: string }
  | { readonly kind: 'actions'; readonly ms: number; readonly actions: readonly Action[]; readonly timer: string };

/** A ação única `goto` sem condição (o "Slide…" do controle), ou `null`. */
function singleGoto(list: readonly Action[]): SlideId | null {
  const a = list.length === 1 ? list[0] : undefined;
  return a?.do === 'goto' && a.when === undefined && a.note === undefined ? a.slide : null;
}

/**
 * O valor do controle "Avançar após N s para" num slide (cru). Com `afterMs` E temporizador ao mesmo tempo, o controle
 * mostra o `afterMs` e o temporizador fica nas Regras do Slide (os dois jogam; nenhum some da tela).
 */
export function advanceTargetOf(slide: Pick<Slide, 'timers' | 'advance'> | null | undefined): AdvanceTarget {
  if (!slide) return { kind: 'none' };
  const t = advanceTimerOf(slide);
  if (t) {
    const to = singleGoto(t.actions);
    return to
      ? { kind: 'slide', ms: t.afterMs, slide: to, timer: t.id }
      : { kind: 'actions', ms: t.afterMs, actions: t.actions, timer: t.id };
  }
  if (slide.advance.afterMs !== undefined) return { kind: 'next', ms: slide.advance.afterMs };
  return { kind: 'none' };
}

/** "Próximo slide (Título do seguinte)" — o destino de "Próximo slide" a partir do slide. */
export function nextSlideCaption(doc: EditorDoc, slide: SlideId): string {
  let to: SlideId | null = null;
  try {
    to = resolveSequential(docIndex(doc.project), slide, 'next');
  } catch {
    to = null;
  }
  return to ? `Próximo slide (${slidePhrase(doc, to)})` : 'Próximo slide (fim do capítulo)';
}

/** Frase do controle ("Avançar após 2 s para: Próximo slide (Falhou (slide 7))"); `null` = sem avanço automático. */
export function advanceTargetPhrase(doc: EditorDoc, slide: SlideId, target: AdvanceTarget): string | null {
  switch (target.kind) {
    case 'none':
      return null;
    case 'next':
      return `Avançar após ${seconds(target.ms)} para: ${nextSlideCaption(doc, slide)}`;
    case 'slide':
      return `Avançar após ${seconds(target.ms)} para: ${slidePhrase(doc, target.slide)}`;
    case 'actions':
      return `Após ${seconds(target.ms)}: ${target.actions.length === 1 ? '1 ação' : `${target.actions.length} ações`}`;
  }
}

// ---------------------------------------------------------------------------------------------
// Regras do Slide
// ---------------------------------------------------------------------------------------------

/** Uma regra da lista "Regras do Slide": regra (`Watch`) ou temporizador (fora o do "Avançar após"). */
export type SlideRule =
  | { readonly kind: 'watch'; readonly watch: Watch; readonly index: number }
  | { readonly kind: 'timer'; readonly timer: SlideTimer; readonly index: number };

/** As Regras do Slide (as regras e os temporizadores, menos o do "Avançar após… para"). */
export function slideRules(slide: Pick<Slide, 'timers' | 'watches' | 'advance'> | null | undefined): SlideRule[] {
  if (!slide) return [];
  const adv = advanceTimerOf(slide);
  const out: SlideRule[] = (slide.watches ?? []).map((watch, index) => ({ kind: 'watch' as const, watch, index }));
  (slide.timers ?? []).forEach((timer, index) => {
    if (timer !== adv) out.push({ kind: 'timer', timer, index });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Condições de objeto
// ---------------------------------------------------------------------------------------------

/** O objeto tem condição (ƒ)? */
export function hasObjectLogic(o: Pick<SceneObject, 'visibleWhen' | 'enabledWhen'> & { imageExpr?: string }): boolean {
  return o.visibleWhen !== undefined || o.enabledWhen !== undefined || o.imageExpr !== undefined;
}

/** As frases das condições de um objeto ("Visível quando Placar ≥ 3"). */
export function objectLogicPhrases(o: ReadonlyObject, doc: EditorDoc): string[] {
  const out: string[] = [];
  if (o.visibleWhen !== undefined) out.push(`Visível quando ${conditionPhrase(o.visibleWhen, doc)}`);
  if (o.enabledWhen !== undefined) out.push(`Habilitado quando ${conditionPhrase(o.enabledWhen, doc)}`);
  const img = (o as { imageExpr?: string }).imageExpr;
  if (img !== undefined) out.push(`Trocar imagem conforme ${img}`);
  return out;
}

/** Objetos do slide (visto) com condição: ID → frases. */
export function objectsWithLogic(doc: EditorDoc, slide: SlideId): Map<ObjectId, string[]> {
  const out = new Map<ObjectId, string[]>();
  walkObjects(doc, slide, (o) => {
    if (hasObjectLogic(o as ReadonlyObject & { imageExpr?: string })) out.set(o.id, objectLogicPhrases(o, doc));
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Selos do slide (faixa de miniaturas e Classificação)
// ---------------------------------------------------------------------------------------------

/** Um selo de lógica: ícones + a frase de cada um. */
export interface SlideLogicBadge {
  /** "ƒ ⏱ ✦". */
  readonly label: string;
  /** As frases (dica e leitor de tela). */
  readonly phrases: readonly string[];
}

const memo = new WeakMap<object, WeakMap<object, SlideLogicBadge | null>>();

/**
 * O selo de lógica de um slide (ƒ, ⏱, ↷, ⛔, ✦) com as frases, ou `null`. Memoizado pela referência do slide e do
 * projeto (a faixa pede a cada desenho). Slide não carregado: só o ↷ (a cópia `Section.conditional` está no projeto).
 */
export function slideLogicBadge(doc: EditorDoc, id: SlideId): SlideLogicBadge | null {
  const s = rawSlide(doc, id);
  if (!s) return conditionalOnlyBadge(doc, id);
  let byProject = memo.get(s);
  if (!byProject) memo.set(s, (byProject = new WeakMap()));
  if (byProject.has(doc.project)) return byProject.get(doc.project) ?? null;
  const b = computeBadge(doc, id, s);
  byProject.set(doc.project, b);
  return b;
}

function conditionalOnlyBadge(doc: EditorDoc, id: SlideId): SlideLogicBadge | null {
  const place = placeOf(doc.project, id);
  if (!place) return null;
  const sec = doc.project.chapters[place.ci]?.sections[place.si];
  const cond = sec?.conditional?.[id];
  return cond === undefined
    ? null
    : { label: '↷', phrases: [`Mostrar na sequência só quando ${conditionPhrase(cond, doc)}`] };
}

function computeBadge(doc: EditorDoc, id: SlideId, s: Slide): SlideLogicBadge | null {
  const icons: string[] = [];
  const phrases: string[] = [];
  const objects = doc.slides[id] ? objectsWithLogic(doc, id) : new Map<ObjectId, string[]>();
  if (objects.size) {
    icons.push('ƒ');
    phrases.push(
      objects.size === 1
        ? `1 objeto com condição: ${[...objects.values()][0]?.join('; ')}`
        : `${objects.size} objetos com condição (Visível/Habilitado quando…)`,
    );
  }
  const target = advanceTargetOf(s);
  if (s.timers?.length) {
    icons.push('⏱');
    for (const t of s.timers)
      phrases.push(
        t === advanceTimerOf(s) && target.kind === 'slide'
          ? (advanceTargetPhrase(doc, id, target) as string)
          : timerPhrase(t, doc, id),
      );
  }
  if (s.showWhen !== undefined) {
    icons.push('↷');
    phrases.push(`Mostrar na sequência só quando ${conditionPhrase(s.showWhen, doc)}`);
  }
  if (s.advance.when !== undefined) {
    icons.push('⛔');
    phrases.push(`Só deixar avançar quando ${conditionPhrase(s.advance.when, doc)}`);
  }
  if (s.watches?.length) {
    icons.push('✦');
    for (const w of s.watches) phrases.push(watchPhrase(w, doc, id));
  }
  return icons.length ? { label: icons.join(' '), phrases } : null;
}

/** As Regras do Capítulo do slide (o capítulo que o lista), com as frases. */
export function chapterRulesOf(
  doc: EditorDoc,
  slide: SlideId,
): { chapter: string; title: string; phrases: string[] } | null {
  const place = placeOf(doc.project, slide);
  const ch = place ? doc.project.chapters[place.ci] : undefined;
  if (!ch) return null;
  return { chapter: ch.id, title: ch.title, phrases: (ch.watches ?? []).map((w) => watchPhrase(w, doc, slide)) };
}
