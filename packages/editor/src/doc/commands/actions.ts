/**
 * Comandos da CAMADA SEM CÓDIGO (dono: E11 — docs/EDITOR.md §11): Link (Ctrl+K, "Colocar neste
 * Documento"), Configurações de Ação (ao clicar/tocar e ao passar o mouse/arrastar o dedo), Recebe
 * Toque (`ui`), Ao Entrar/Ao Sair do slide, Escolhas, zona de início do arrasto e Inserir › Jogo
 * (Área de Toque, Rótulo de Variável, Campo de Texto).
 *
 * As duas REGRAS de §11.4 moram aqui e valem para TODO comando que dá navegação a um objeto (Link,
 * Ação, lista de ações, Escolhas) — no MESMO comando, um desfazer só (o link de TRECHO de texto tem
 * as duas em `textLinkRules`, despachado antes do texto — a sessão do E09 grava o trecho):
 * 1. **`ui`**: dar uma ação de clique (ou link de trecho) a um objeto num slide "Ao tocar em qualquer
 *    lugar" marca o objeto `ui: true` (senão o toque nele avançaria a fala — o `flow.inertNav` do
 *    verificador) e a barra avisa.
 * 2. **menu** (regra 6): quando um slide `tapAnywhere` ganha o 2º objeto com navegação para um destino
 *    DIFERENTE (ou ganha `choices`), o comando desliga o `tapAnywhere` (vira quiosque: tocar fora dos
 *    botões não avança mais) e avisa. O `tapActions` fica (inerte; Ctrl+Z devolve tudo).
 * A regra 2 de §11.4 (ligar "Ao tocar em qualquer lugar" num slide que já tem objetos com clique
 * mantém o clique deles: `ui` no mesmo comando) mora no **Avançar Slide** da aba Transições
 * (`setAdvance` de `transition.ts`, E10, `markUi` padrão sim) — o painel Configurações de Ação (modo
 * Slide) usa o MESMO comando, com a mesma pergunta.
 *
 * PURO (`src/doc/`): sem DOM. Objetos só pelas operações do slide visto (`slide-view.ts`).
 */
import type { Draft } from 'immer';
import {
  isNavigationAction,
  resolveSequential,
  worldBounds,
  type Action,
  type Advance,
  type ChoiceMenu,
  type ControlObject,
  type ControlSpec,
  type HotspotObject,
  type Interactions,
  type ObjectId,
  type Placement,
  type ProjectIndex,
  type Rect,
  type Run,
  type Slide,
  type SlideId,
  type StartZone,
  type TextLink,
} from '@vnbobo/format';
import { templateVariablesProblem } from '../../actions/condition.ts';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { newObjectId } from '../ids.ts';
import { docIndex, placeOf, type EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import {
  chainOf,
  insertObjects,
  patchObject,
  readObject,
  requireObject,
  walkObjects,
  type ReadonlyObject,
} from '../slide-view.ts';
import { roundPt } from './canvas.ts';
import { freeName } from './insert.ts';
import { deepEqual } from './text.ts';

type DraftDoc = Draft<EditorDoc>;
type AnyDoc = DraftDoc | EditorDoc;

// ---------------------------------------------------------------------------
// Destinos de Link (janela Link e 1ª aba das Configurações de Ação)
// ---------------------------------------------------------------------------

/** Destinos RELATIVOS da janela Link e da Ação (os do "Colocar neste Documento" + os da Ação). */
export type RelativeTarget = 'next' | 'prev' | 'first' | 'last' | 'lastViewed' | 'endShow';

/**
 * Destino de um Link: um slide pelo ID estável (`goto` — inserir slides não muda o destino), "Ir e
 * voltar" (`call`, conversar e voltar ao hub) ou um destino relativo.
 */
export type LinkTarget =
  { kind: 'slide'; slide: SlideId } | { kind: 'call'; slide: SlideId } | { kind: RelativeTarget };

/** A ação que um destino grava. */
export function linkAction(t: LinkTarget): Action {
  switch (t.kind) {
    case 'slide':
      return { do: 'goto', slide: t.slide };
    case 'call':
      return { do: 'call', slide: t.slide };
    default:
      return { do: t.kind };
  }
}

/** Destino de uma ação de navegação simples (sem `when`/nota); `null` se não for um Link. */
export function linkTargetOfAction(a: Action): LinkTarget | null {
  if (a.when !== undefined) return null;
  switch (a.do) {
    case 'goto':
      return { kind: 'slide', slide: a.slide };
    case 'call':
      return { kind: 'call', slide: a.slide };
    case 'next':
    case 'prev':
    case 'first':
    case 'last':
    case 'lastViewed':
    case 'endShow':
      return { kind: a.do };
    default:
      return null;
  }
}

/** Navegação de topo SEM condição (`when`) — a que o Link troca. */
function isUnconditionalNav(a: Action): boolean {
  return isNavigationAction(a) && a.when === undefined;
}

/**
 * A ação navega (ela mesma ou dentro das listas que contém: `if`, `onFull`, `prompt.then`,
 * resultados de desafio/minigame)?
 */
export function hasNavigation(a: Action): boolean {
  if (isNavigationAction(a)) return true;
  const any = (l: readonly Action[] | undefined): boolean => !!l?.some(hasNavigation);
  switch (a.do) {
    case 'if':
      return any(a.then) || any(a.else);
    case 'giveItem':
      return any(a.onFull);
    case 'prompt':
      return any(a.then);
    case 'challenge':
    case 'startModule':
      return (
        any(a.onWin) ||
        any(a.onLose) ||
        (a.do === 'challenge' && any(a.onSkip)) ||
        Object.values(a.outcomes ?? {}).some((l) => any(l))
      );
    default:
      return false;
  }
}

/**
 * Destino do Link de uma lista: a ÚLTIMA navegação de topo SEM condição (a que vale — FORMATO
 * §8.1); as condicionais (`when`) depois dela não a anulam (só valem quando a condição é
 * verdadeira). `null` = sem link (ou a última navegação não é um destino da janela Link).
 */
export function linkTargetOf(list: readonly Action[] | undefined): LinkTarget | null {
  if (!list) return null;
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i] as Action;
    if (isUnconditionalNav(a)) return linkTargetOfAction(a);
  }
  return null;
}

/**
 * A lista tem navegação que a janela Link NÃO mostra nem troca: condicional (`when`) ou dentro de
 * outra ação ("Se…", resultados). Ela fica na lista; a janela avisa.
 */
export function hasOtherNavigation(list: readonly Action[] | undefined): boolean {
  return !!list?.some((a) => !isUnconditionalNav(a) && hasNavigation(a));
}

/**
 * Lista de clique com o Link trocado: as ações que NÃO navegam ficam (o "Somar 1 em Placar" antes
 * do salto continua) e a navegação CONDICIONAL também (`when`, "Se…" — lógica avançada da lista,
 * não se perde em silêncio); só a navegação de topo sem condição sai. O destino novo entra no
 * LUGAR da navegação trocada (a ordem com as condicionais não muda); sem navegação antes, entra
 * antes da 1ª ação que navega com condição (a condicional continua valendo quando verdadeira — a
 * ÚLTIMA navegação vence, FORMATO §8.1) ou no fim. `null` = Remover Link.
 */
export function withLink(list: readonly Action[] | undefined, target: LinkTarget | null): Action[] {
  const kept: Action[] = [];
  let at = -1;
  for (const a of list ?? []) {
    if (isUnconditionalNav(a)) at = kept.length;
    else kept.push(a);
  }
  if (!target) return kept;
  if (at < 0) {
    at = kept.findIndex(hasNavigation);
    if (at < 0) at = kept.length;
  }
  return [...kept.slice(0, at), linkAction(target), ...kept.slice(at)];
}

// ---------------------------------------------------------------------------
// Regras do `ui` e do menu (§11.4) — puras, também usadas pela interface e pelo "Verificar"
// ---------------------------------------------------------------------------

/** O objeto tem clique próprio (ação `on.click` ou trecho de texto com link de clique)? */
export function hasClick(o: ReadonlyObject | null | undefined): boolean {
  if (!o) return false;
  if (o.on?.click?.length) return true;
  if (o.kind === 'shape' && o.text) return o.text.paragraphs.some((p) => p.runs.some((r) => !!r.link?.click?.length));
  return false;
}

/** Chave comparável de um destino de navegação a partir do slide `from` (`null` = sem destino). */
export function navKey(a: Action, from: SlideId, index: ProjectIndex): string | null {
  switch (a.do) {
    case 'goto':
    case 'call':
      return `slide:${a.slide}`;
    case 'next':
    case 'prev':
    case 'first':
    case 'last': {
      const to = resolveSequential(index, from, a.do);
      return to ? `slide:${to}` : a.do === 'next' ? '@end' : null;
    }
    case 'randomGoto':
      return `random:${[...a.slides].sort().join(',')}`;
    case 'gameOver':
      return a.slide ? `slide:${a.slide}` : '@gameOver';
    case 'startChapter':
      return `@chapter:${a.chapter}`;
    case 'lastViewed':
    case 'endShow':
    case 'return':
    case 'retry':
    case 'load':
    case 'newGame':
      return `@${a.do}`;
    default:
      return null;
  }
}

/** Destinos de navegação de uma lista (inclusive aninhadas: `if`, resultados…). */
export function listDestinations(list: readonly Action[] | undefined, from: SlideId, index: ProjectIndex): Set<string> {
  const out = new Set<string>();
  const visit = (l: readonly Action[] | undefined): void => {
    for (const a of l ?? []) {
      const k = navKey(a, from, index);
      if (k) out.add(k);
      if (a.do === 'if') {
        visit(a.then);
        visit(a.else);
      } else if (a.do === 'giveItem') visit(a.onFull);
      else if (a.do === 'prompt') visit(a.then);
      else if (a.do === 'challenge' || a.do === 'startModule') {
        visit(a.onWin);
        visit(a.onLose);
        if (a.do === 'challenge') visit(a.onSkip);
        for (const v of Object.values(a.outcomes ?? {})) visit(v);
      }
    }
  };
  visit(list);
  return out;
}

/** Destinos de CLIQUE de um objeto (a ação dele e os links de trecho do texto). */
export function objectDestinations(o: ReadonlyObject, from: SlideId, index: ProjectIndex): Set<string> {
  const out = listDestinations(o.on?.click as Action[] | undefined, from, index);
  if (o.kind === 'shape' && o.text) {
    for (const p of o.text.paragraphs)
      for (const r of p.runs)
        for (const k of listDestinations(r.link?.click as Action[] | undefined, from, index)) out.add(k);
  }
  return out;
}

/** Objetos com navegação de clique num slide e a união dos destinos. */
export interface ClickNavigation {
  /** Objetos (IDs) com pelo menos um destino de clique. */
  owners: ObjectId[];
  /** Destinos distintos (todas as chaves). */
  destinations: Set<string>;
}

/** Objetos que navegam ao clique (o slide visto). */
export function clickNavigation(doc: AnyDoc, slide: SlideId): ClickNavigation {
  const index = docIndex(baseDoc(doc).project);
  const owners: ObjectId[] = [];
  const destinations = new Set<string>();
  walkObjects(doc, slide, (o) => {
    const d = objectDestinations(o, slide, index);
    if (!d.size) return;
    owners.push(o.id);
    for (const k of d) destinations.add(k);
  });
  return { owners, destinations };
}

/**
 * O slide `tapAnywhere` é um MENU (`flow.tapAnywhereMenu`, docs/EDITOR.md §11.4 regra 6): tem
 * `choices`, ou 2+ objetos com navegação de clique e 2+ destinos diferentes. Tocar fora dos botões
 * levaria ao próximo slide em silêncio.
 */
export function isTapAnywhereMenu(slide: Pick<Slide, 'advance' | 'choices'>, nav: ClickNavigation): boolean {
  if (!slide.advance.tapAnywhere) return false;
  if (slide.choices?.items.length) return true;
  return nav.owners.length >= 2 && nav.destinations.size >= 2;
}

/** Avisos das regras (§11.4), exportados para a interface e os testes. */
export const RULE_MESSAGES = {
  uiOne: "Este objeto recebe o toque mesmo com 'Ao tocar em qualquer lugar'.",
  uiMany: (n: number) => `${n} objetos recebem o toque mesmo com 'Ao tocar em qualquer lugar'.`,
  menu: 'Este slide virou um menu: tocar fora dos botões não avança mais (Ctrl+Z desfaz).',
  onExitNav: 'A navegação no "Ao sair do slide" é ignorada pelo jogo (use "Ao entrar" ou um botão).',
} as const;

/** Slide do rascunho (campos do SLIDE; objetos só pelo `slide-view`). */
function slideDraft(draft: DraftDoc, id: SlideId): Draft<Slide> {
  requireLoaded(draft, id);
  return draft.slides[id] as Draft<Slide>;
}

/**
 * Aplica as regras do `ui` e do menu depois de um comando que mexeu na navegação de `touched`
 * (objetos do slide). `before` = o slide no documento ORIGINAL (para saber se o slide GANHOU um
 * destino — regra 6 só dispara na mudança, nunca por editar outra coisa num slide importado).
 */
function applyRules(
  draft: DraftDoc,
  slide: SlideId,
  touched: readonly ObjectId[],
  ctx: { warn(t: string): void },
): void {
  const s = slideDraft(draft, slide);
  if (!s.advance.tapAnywhere) return;
  // regra 1: `ui` no dono do clique
  let marked = 0;
  for (const id of touched) {
    const o = readObject(draft, slide, id);
    if (o && hasClick(o) && o.ui !== true) {
      patchObject(draft, slide, id, { ui: true });
      marked++;
    }
  }
  if (marked === 1) ctx.warn(RULE_MESSAGES.uiOne);
  else if (marked > 1) ctx.warn(RULE_MESSAGES.uiMany(marked));
  // regra 6: o slide virou menu?
  const base = baseDoc(draft);
  const before = base.slides[slide] ? clickNavigation(base, slide) : { owners: [], destinations: new Set<string>() };
  const after = clickNavigation(draft, slide);
  const gained = [...after.destinations].some((k) => !before.destinations.has(k));
  if (gained && isTapAnywhereMenu({ advance: s.advance, ...(s.choices ? { choices: s.choices } : {}) }, after)) {
    turnIntoMenu(s, ctx);
  }
}

/** Desliga o "tocar em qualquer lugar" (o slide vira quiosque) e avisa. */
function turnIntoMenu(s: Draft<Slide>, ctx: { warn(t: string): void }): void {
  const advance: Advance = { ...(s.advance as Advance) };
  delete advance.tapAnywhere;
  s.advance = advance;
  ctx.warn(RULE_MESSAGES.menu);
}

/** Lista "vazia" vira ausente (como o importador grava). */
function listOrUndefined(list: readonly Action[] | null | undefined): Action[] | undefined {
  return list && list.length ? [...list] : undefined;
}

/**
 * `Interactions` sem listas vazias (ou `undefined`). A política de toque do hover sozinha (sem
 * nenhuma lista) não significa nada e sai junto.
 */
function cleanInteractions(on: Interactions): Interactions | undefined {
  const out: Interactions = {};
  if (on.click?.length) out.click = on.click;
  if (on.hover?.length) out.hover = on.hover;
  if (!out.click && !out.hover) return undefined;
  if (on.hoverTouch !== undefined) out.hoverTouch = on.hoverTouch;
  return out;
}

// ---------------------------------------------------------------------------
// Configurações de Ação / lista de ações de um objeto
// ---------------------------------------------------------------------------

export interface SetInteractionsArgs {
  slide: SlideId;
  id: ObjectId;
  /** Ao clicar/tocar (`undefined` = mantém; `null`/`[]` = nenhuma). */
  click?: readonly Action[] | null;
  /** Ao passar o mouse/arrastar o dedo. */
  hover?: readonly Action[] | null;
  /** No toque, o hover: `drag` (padrão), `tap`, `none`. `null` = padrão. */
  hoverTouch?: Interactions['hoverTouch'] | null;
  /** Rótulo da história (padrão "Configurações de Ação"). */
  label?: string;
}

/**
 * Configurações de Ação de UM objeto (as duas abas e a lista de ações avançada): troca `on` inteiro
 * e aplica as regras do `ui` e do menu no MESMO comando.
 */
export const setInteractions = defineCommand<SetInteractionsArgs>({
  id: 'actions.setInteractions',
  label: (a) => a.label ?? 'Configurações de Ação',
  apply(draft, args, ctx) {
    requireLoaded(draft, args.slide);
    const o = requireObject(draft, args.slide, args.id);
    const cur = (o.on ?? {}) as Interactions;
    const next: Interactions = { ...cur };
    if (args.click !== undefined) {
      const l = listOrUndefined(args.click);
      if (l) next.click = l;
      else delete next.click;
    }
    if (args.hover !== undefined) {
      const l = listOrUndefined(args.hover);
      if (l) next.hover = l;
      else delete next.hover;
    }
    if (args.hoverTouch !== undefined) {
      // `drag` é o padrão: gravado como ausente (o que já estava gravado igual fica)
      if (args.hoverTouch === null || (args.hoverTouch === 'drag' && cur.hoverTouch !== 'drag')) delete next.hoverTouch;
      else next.hoverTouch = args.hoverTouch;
    }
    // nada mudou (a lista aberta e gravada sem mudança): nenhuma entrada, nem "limpeza"
    if (deepEqual(next, cur)) return;
    const on = cleanInteractions(next);
    if (deepEqual(on ?? null, o.on ?? null)) return;
    patchObject(draft, args.slide, args.id, { on });
    applyRules(draft, args.slide, [args.id], ctx);
  },
});

export interface SetLinkArgs {
  slide: SlideId;
  /** Objetos selecionados (o PowerPoint põe o mesmo hiperlink em todos). */
  ids: readonly ObjectId[];
  /** Destino; `null` = Remover Link (só a navegação sai; as outras ações ficam). */
  target: LinkTarget | null;
}

/**
 * Janela **Link** (Ctrl+K) e "Remover Link": grava a MESMA `on.click` da 1ª aba da Ação
 * (`goto`/`call`/`next`/`prev`/`first`/`last`/`lastViewed`/`endShow`), com as regras do `ui` e do
 * menu no mesmo comando.
 */
export const setLink = defineCommand<SetLinkArgs>({
  id: 'actions.setLink',
  label: (a) => (a.target ? 'Link' : 'Remover Link'),
  apply(draft, args, ctx) {
    requireLoaded(draft, args.slide);
    if (!args.ids.length) throw new CommandError('Selecione um objeto para o link.');
    const t = args.target;
    if (t && (t.kind === 'slide' || t.kind === 'call') && !placeOf(baseDoc(draft).project, t.slide)) {
      throw new CommandError('O slide de destino não existe.');
    }
    const touched: ObjectId[] = [];
    for (const id of args.ids) {
      const o = requireObject(draft, args.slide, id);
      const click = withLink(o.on?.click as Action[] | undefined, args.target);
      const on = cleanInteractions({ ...((o.on ?? {}) as Interactions), click });
      if (deepEqual(on ?? null, o.on ?? null)) continue;
      patchObject(draft, args.slide, id, { on });
      touched.push(id);
    }
    if (args.target) applyRules(draft, args.slide, touched, ctx);
  },
});

export interface SetUiArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  ui: boolean;
}

export interface TextLinkRulesArgs {
  slide: SlideId;
  /** A forma cujo texto (em edição) vai ganhar o link de trecho. */
  id: ObjectId;
  /** O destino que o trecho vai ganhar. */
  target: LinkTarget;
}

/**
 * Regras do `ui` e do menu (§11.4) do link de TRECHO de texto, despachadas ANTES de a sessão de
 * texto do E09 gravar o link (a sessão não aceita passo extra no mesmo `commit` — Pedido 2): a forma
 * ganha `ui` (regra 1) e, se o destino NOVO faz do slide `tapAnywhere` um menu, o `tapAnywhere` sai
 * (regra 6). A conta é a do slide DEPOIS do link e é exata: o trecho só troca a navegação dele, então
 * os outros donos e destinos ficam; com 2+ donos, o outro dono guarda um destino ≠ do novo. Ordem das
 * entradas = estado coerente a cada Ctrl+Z (nunca um link inerte; sem o link, o slide fica quiosque
 * com o outro botão).
 */
export const textLinkRules = defineCommand<TextLinkRulesArgs>({
  id: 'actions.textLinkRules',
  label: 'Link',
  apply(draft, args, ctx) {
    const s = slideDraft(draft, args.slide);
    const o = requireObject(draft, args.slide, args.id);
    if (!s.advance.tapAnywhere) return;
    if (o.ui !== true) {
      patchObject(draft, args.slide, args.id, { ui: true });
      ctx.warn(RULE_MESSAGES.uiOne);
    }
    const key = navKey(linkAction(args.target), args.slide, docIndex(baseDoc(draft).project));
    const before = clickNavigation(draft, args.slide);
    if (!key || before.destinations.has(key)) return;
    const after: ClickNavigation = {
      owners: [...new Set([...before.owners, args.id])],
      destinations: new Set([...before.destinations, key]),
    };
    if (isTapAnywhereMenu({ advance: s.advance, ...(s.choices ? { choices: s.choices } : {}) }, after)) {
      turnIntoMenu(s, ctx);
    }
  },
});

/** Jogo › **Recebe Toque** (`ui`): num slide de fala, só objetos marcados recebem o toque. */
export const setUiElement = defineCommand<SetUiArgs>({
  id: 'actions.setUi',
  label: 'Recebe Toque',
  apply(draft, args) {
    requireLoaded(draft, args.slide);
    for (const id of args.ids) {
      requireObject(draft, args.slide, id);
      patchObject(draft, args.slide, id, { ui: args.ui ? true : undefined });
    }
  },
});

// ---------------------------------------------------------------------------
// Do slide: Ao Entrar / Ao Sair / toque / Avançar / Escolhas / zona de início
// ---------------------------------------------------------------------------

export interface SetSlideActionsArgs {
  slide: SlideId;
  onEnter?: readonly Action[] | null;
  onExit?: readonly Action[] | null;
  /** O que o toque em qualquer lugar faz (padrão `next`). `null` = o padrão. */
  tapActions?: readonly Action[] | null;
  /** Atalhos de entrada (`input.<ação>`), inteiros. `null` = nenhum. */
  input?: Readonly<Record<string, readonly Action[]>> | null;
  label?: string;
}

/** O toque padrão (`[{ do: 'next' }]`, o que o runtime faz sem `tapActions`). */
function isDefaultTap(l: readonly Action[]): boolean {
  return l.length === 1 && deepEqual(l[0], { do: 'next' });
}

/** Contém navegação (inclusive aninhada)? */
function navigates(list: readonly Action[] | undefined): boolean {
  if (!list) return false;
  return list.some(
    (a) =>
      isNavigationAction(a) ||
      (a.do === 'if' && (navigates(a.then) || navigates(a.else))) ||
      (a.do === 'giveItem' && navigates(a.onFull)) ||
      (a.do === 'prompt' && navigates(a.then)),
  );
}

/**
 * Jogo › **Ao Entrar/Sair do Slide** (`onEnter`/`onExit`) e o que o toque faz (`tapActions`). A
 * navegação no Ao Sair é ignorada pelo runtime (FORMATO §8.1 regra 7): o comando grava e AVISA.
 */
export const setSlideActions = defineCommand<SetSlideActionsArgs>({
  id: 'actions.setSlideActions',
  label: (a) => a.label ?? 'Ao Entrar/Sair do Slide',
  apply(draft, args, ctx) {
    const s = slideDraft(draft, args.slide);
    const set = (key: 'onEnter' | 'onExit', list: readonly Action[] | null | undefined): void => {
      if (list === undefined || deepEqual(list, s[key] ?? null)) return;
      const l = listOrUndefined(list);
      if (deepEqual(l ?? null, s[key] ?? null)) return;
      if (l) s[key] = l;
      else delete s[key];
      if (key === 'onExit' && navigates(l)) ctx.warn(RULE_MESSAGES.onExitNav);
    };
    set('onEnter', args.onEnter);
    set('onExit', args.onExit);
    if (args.tapActions !== undefined) {
      const l = listOrUndefined(args.tapActions);
      const cur = s.advance.tapActions;
      // gravada sem mudança (inclusive o `next` explícito dos modelos): fica como está
      const same = deepEqual(l ?? null, cur ?? null) || (!cur && !!l && isDefaultTap(l));
      if (!same) {
        const advance: Advance = { ...(s.advance as Advance) };
        if (!l || isDefaultTap(l)) delete advance.tapActions;
        else advance.tapActions = l;
        s.advance = advance;
      }
    }
    if (args.input !== undefined && !deepEqual(args.input, s.input ?? null)) {
      const entries = Object.entries(args.input ?? {}).filter(([, l]) => l.length);
      const input = entries.length ? Object.fromEntries(entries.map(([k, l]) => [k, [...l]])) : undefined;
      if (!deepEqual(input ?? null, s.input ?? null)) {
        if (input) s.input = input;
        else delete s.input;
      }
    }
  },
});

/** Caixa no slide (pt) de um objeto do slide visto, para a ordem visual. */
function boxOf(doc: AnyDoc, slide: SlideId, id: ObjectId): Rect | null {
  const chain = chainOf(doc, slide, id);
  return chain ? worldBounds(chain as unknown as Placement[]) : null;
}

/** Ordem VISUAL (de cima para baixo, da esquerda para a direita — FORMATO §5.7). */
export function visualOrder(doc: AnyDoc, slide: SlideId, ids: readonly ObjectId[]): ObjectId[] {
  const boxes = ids.map((id) => ({ id, b: boxOf(doc, slide, id) }));
  const rowTolerance = 8;
  return boxes
    .sort((p, q) => {
      const a = p.b ?? { x: 0, y: 0, w: 0, h: 0 };
      const b = q.b ?? { x: 0, y: 0, w: 0, h: 0 };
      if (Math.abs(a.y - b.y) > rowTolerance) return a.y - b.y;
      return a.x - b.x;
    })
    .map((p) => p.id);
}

export interface SetChoicesArgs {
  slide: SlideId;
  /** Os objetos das escolhas (gravados na ordem VISUAL); `null`/vazio = sem escolhas. */
  items: readonly ObjectId[] | null;
  /** ↑ no primeiro vai ao último (padrão sim). */
  wrap?: boolean;
}

/**
 * Jogo › **Escolhas** (`choices`): menu navegável por ↑/↓/Enter, com os itens na ordem VISUAL. Os
 * itens ficam `ui`; num slide "Ao tocar em qualquer lugar" o slide vira menu (regra 6).
 */
export const setChoices = defineCommand<SetChoicesArgs>({
  id: 'actions.setChoices',
  label: (a) => (a.items?.length ? 'Escolhas' : 'Remover Escolhas'),
  apply(draft, args, ctx) {
    const s = slideDraft(draft, args.slide);
    const ids = [...new Set(args.items ?? [])];
    for (const id of ids) requireObject(draft, args.slide, id);
    if (!ids.length) {
      if (s.choices) delete s.choices;
      return;
    }
    const items = visualOrder(draft, args.slide, ids);
    const choices: ChoiceMenu = { ...((s.choices ?? {}) as ChoiceMenu), items };
    if (args.wrap === false) choices.wrap = false;
    else delete choices.wrap;
    if (deepEqual(choices, s.choices ?? null)) return;
    const had = !!s.choices?.items.length;
    s.choices = choices;
    const noClick = items.filter((id) => !hasClick(readObject(draft, args.slide, id)));
    if (noClick.length)
      ctx.warn(
        noClick.length === 1
          ? 'Uma escolha ainda não tem ação ao clicar (Link ou Configurações de Ação).'
          : `${noClick.length} escolhas ainda não têm ação ao clicar (Link ou Configurações de Ação).`,
      );
    if (s.advance.tapAnywhere) {
      const marked = items.filter((id) => readObject(draft, args.slide, id)?.ui !== true);
      for (const id of marked) patchObject(draft, args.slide, id, { ui: true });
      if (!had) turnIntoMenu(s, ctx);
    }
  },
});

export interface SetStartZoneArgs {
  slide: SlideId;
  /** Objeto(s) ou retângulo onde o arrasto de hover precisa começar; `null` = sem zona. */
  zone: StartZone | null;
}

/** Zona de início do arrasto (labirintos por hover no toque — `touch.startZone`). */
export const setStartZone = defineCommand<SetStartZoneArgs>({
  id: 'actions.setStartZone',
  label: (a) => (a.zone ? 'Zona de Início' : 'Remover Zona de Início'),
  apply(draft, args) {
    const s = slideDraft(draft, args.slide);
    const zone = Array.isArray(args.zone) ? (args.zone.length === 1 ? args.zone[0] : [...args.zone]) : args.zone;
    if (typeof zone === 'string') requireObject(draft, args.slide, zone);
    else if (Array.isArray(zone)) {
      if (!zone.length) throw new CommandError('Escolha pelo menos um objeto.');
      for (const id of zone) requireObject(draft, args.slide, id);
    }
    if (zone === null || zone === undefined) {
      if (s.touch) {
        const touch = { ...s.touch };
        delete touch.startZone;
        if (Object.keys(touch).length) s.touch = touch;
        else delete s.touch;
      }
      return;
    }
    if (deepEqual(zone, s.touch?.startZone ?? null)) return;
    s.touch = { ...(s.touch ?? {}), startZone: zone as StartZone };
  },
});

// ---------------------------------------------------------------------------
// Inserir › Jogo
// ---------------------------------------------------------------------------

/** Nomes-base em português (como o PowerPoint numeraria). */
export const GAME_BASE_NAMES = {
  hotspot: 'Área de Toque',
  label: 'Rótulo de Variável',
  textInput: 'Campo de Texto',
} as const;

/** Tamanho do clique sem arrastar (pt). */
export const GAME_CLICK_SIZE = {
  hotspot: { w: 96, h: 48 },
  label: { w: 160, h: 36 },
  textInput: { w: 220, h: 36 },
} as const;

function cleanBox(box: Rect): Rect {
  const r = { x: roundPt(box.x), y: roundPt(box.y), w: roundPt(box.w), h: roundPt(box.h) };
  if (!(r.w > 0 && r.h > 0) || !Number.isFinite(r.x + r.y + r.w + r.h)) throw new CommandError('Tamanho inválido.');
  return r;
}

export interface InsertHotspotArgs {
  slide: SlideId;
  box: Rect;
}

/**
 * Inserir › **Área de Toque** (`hotspot`): retângulo invisível que recebe toque/hover — no editor,
 * contorno tracejado (camada `canvas/layers/actions.tsx`). Selecionada para receber a ação.
 */
export const insertHotspot = defineCommand<InsertHotspotArgs>({
  id: 'actions.insertHotspot',
  label: 'Inserir Área de Toque',
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    const id = newObjectId(args.slide, ctx.newUlid);
    const o: HotspotObject = {
      id,
      name: freeName(draft, args.slide, GAME_BASE_NAMES.hotspot),
      kind: 'hotspot',
      ...cleanBox(args.box),
    };
    insertObjects(draft, args.slide, { parent: null }, [o]);
    return { slide: args.slide, slides: [args.slide], objects: [id] };
  },
});

/**
 * Estilo padrão do texto de controles novos (Calibri 18, como a caixa de texto). O preto é o ponto de partida: ao
 * pôr no slide, a cor vira a legível sobre o que está atrás (`actions/contrast.ts` — branco no fundo escuro).
 */
export const CONTROL_TEXT_STYLE = { font: 'Calibri', size: 18, color: '#000000' } as const;

export interface InsertControlArgs {
  slide: SlideId;
  box: Rect;
  control: ControlSpec;
}

/**
 * Variável citada por um controle (rótulo: as do modelo `{…}` — sintaxe e variável DECLARADA, o
 * placar com erro de digitação não chega ao jogo; campo: a ligada). `current` = o controle gravado:
 * o modelo que não mudou não é reavaliado (editar outra coisa num importado não é recusado).
 */
function checkControl(draft: DraftDoc, control: ControlSpec, current?: ControlSpec): void {
  const variables = baseDoc(draft).project.variables;
  if (control.type === 'textInput' && !variables.some((v) => v.name === control.variable))
    throw new CommandError(`A variável "${control.variable}" não existe (Jogo › Variáveis).`);
  if (control.type !== 'label') return;
  if (!control.text.trim()) throw new CommandError('O rótulo precisa de um texto.');
  if (current?.type === 'label' && current.text === control.text) return;
  const problem = templateVariablesProblem(control.text, variables);
  if (problem) throw new CommandError(`Texto do rótulo: ${problem}`);
}

/**
 * Inserir › **Rótulo de Variável** (`control label`, modelo com `{Placar}`) e **Campo de Texto**
 * (`control textInput` ligado a uma variável). O texto novo em Calibri leva a substituta livre.
 */
export const insertControl = defineCommand<InsertControlArgs>({
  id: 'actions.insertControl',
  label: (a) => (a.control.type === 'label' ? 'Inserir Rótulo de Variável' : 'Inserir Campo de Texto'),
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    checkControl(draft, args.control);
    const id = newObjectId(args.slide, ctx.newUlid);
    const base = args.control.type === 'label' ? GAME_BASE_NAMES.label : GAME_BASE_NAMES.textInput;
    const o: ControlObject = {
      id,
      name: freeName(draft, args.slide, base),
      kind: 'control',
      ...cleanBox(args.box),
      control: args.control,
    };
    insertObjects(draft, args.slide, { parent: null }, [o]);
    const font = args.control.style?.font;
    const subs = draft.project.fonts.substitutions;
    if (font === 'Calibri' && !subs[font]) subs[font] = { family: 'Carlito', metricCompatible: true };
    return { slide: args.slide, slides: [args.slide], objects: [id] };
  },
});

export interface SetControlArgs {
  slide: SlideId;
  id: ObjectId;
  control: ControlSpec;
}

/** Edita um Rótulo de Variável (modelo) ou um Campo de Texto (variável, dica, limite…). */
export const setControl = defineCommand<SetControlArgs>({
  id: 'actions.setControl',
  label: (a) => (a.control.type === 'label' ? 'Rótulo de Variável' : 'Campo de Texto'),
  apply(draft, args) {
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'control') throw new CommandError('Selecione um Rótulo de Variável ou um Campo de Texto.');
    checkControl(draft, args.control, o.control as ControlSpec);
    if (deepEqual(o.control, args.control)) return;
    patchObject(draft, args.slide, args.id, { control: args.control }, 'control');
  },
});

// ---------------------------------------------------------------------------
// Link de TRECHO de texto: as regras vão em `textLinkRules` (o texto muda pela sessão do E09)
// ---------------------------------------------------------------------------

/** Algum trecho do corpo tem link de clique? */
export function runsHaveClick(runs: readonly Run[]): boolean {
  return runs.some((r) => !!r.link?.click?.length);
}

/**
 * O link de um trecho como dado para a sessão de texto (`RunStyleChange` `link`): o clique troca
 * como o do objeto (`withLink` — as outras ações e a navegação condicional ficam); o hover fica.
 * `null` = o trecho fica sem link.
 */
export function textLinkFor(target: LinkTarget | null, current: TextLink | null): TextLink | null {
  const click = withLink(current?.click, target);
  const out: TextLink = { ...(current ?? {}) };
  if (click.length) out.click = click;
  else delete out.click;
  return out.click || out.hover?.length ? out : null;
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'actions.setInteractions': (f) => [
    // filho de grupo girado/espelhado: só a chave de topo `on` muda
    { slide: f.slide, id: f.shape, click: [{ do: 'goto', slide: f.otherSlide }], hover: [{ do: 'next' }] },
    { slide: f.slide, id: f.hotspot, click: null, hoverTouch: 'tap' },
    { slide: f.slide, id: f.nestedChild, click: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }] },
  ],
  'actions.setLink': (f) => [
    { slide: f.slide, ids: [f.shape, f.image], target: { kind: 'slide', slide: f.otherSlide } },
    { slide: f.slide, ids: [f.top], target: null },
    { slide: f.slide, ids: [f.nestedChild], target: { kind: 'prev' } },
    // fala com ▶: um 2º destino diferente vira menu (regra 6)
    { slide: 'a.s7', ids: ['a.s7/2'], target: { kind: 'slide', slide: 'a.s1' } },
  ],
  'actions.textLinkRules': () => [
    // fala com ▶ (`next`): o trecho da caixa de fala ganha outro destino → `ui` + vira menu
    { slide: 'a.s7', id: 'a.s7/2', target: { kind: 'slide', slide: 'a.s1' } },
    // o mesmo destino do ▶: só o `ui` (slide que não é de fala = nenhum patch: test/actions-commands)
    { slide: 'a.s7', id: 'a.s7/2', target: { kind: 'next' } },
  ],
  'actions.setUi': (f) => [
    { slide: f.slide, ids: [f.shape, f.nestedChild], ui: true },
    { slide: f.slide, ids: [f.hotspot], ui: false },
  ],
  'actions.setSlideActions': (f) => [
    { slide: f.slide, onEnter: null, onExit: [{ do: 'next' }] },
    { slide: 'a.s7', tapActions: [{ do: 'goto', slide: 'a.s1' }], input: { chart: [{ do: 'pause' }] } },
  ],
  'actions.setChoices': (f) => [
    { slide: f.slide, items: [f.top, f.shape] },
    { slide: f.slide, items: null },
    { slide: 'a.s7', items: ['a.s7/3', 'a.s7/2'], wrap: false },
  ],
  'actions.setStartZone': (f) => [
    { slide: f.slide, zone: [f.hotspot, f.shape] },
    { slide: f.slide, zone: null },
    { slide: f.otherSlide, zone: { x: 0, y: 0, w: 100, h: 100 } },
  ],
  'actions.insertHotspot': (f) => [{ slide: f.slide, box: { x: 10, y: 20, w: 96, h: 48 } }],
  'actions.insertControl': (f) => [
    { slide: f.slide, box: { x: 10, y: 20, w: 160, h: 36 }, control: { type: 'label', text: '{money} C' } },
    {
      slide: f.otherSlide,
      box: { x: 10, y: 20, w: 220, h: 36 },
      control: { type: 'textInput', variable: 'money', numeric: true, style: { ...CONTROL_TEXT_STYLE } },
    },
  ],
  'actions.setControl': (f) => [
    { slide: f.slide, id: f.control, control: { type: 'label', text: 'Placar: {money}' } },
    { slide: f.slide, id: f.control, control: { type: 'textInput', variable: 'money', placeholder: 'Quanto?' } },
  ],
};
