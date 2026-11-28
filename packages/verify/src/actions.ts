/**
 * Listas de ações de NÍVEL MAIS ALTO de um slide e a navegação EFETIVA de cada lista.
 *
 * `forEachAction` (formato) visita ações soltas; o verificador precisa da ESTRUTURA das listas
 * para aplicar a regra 3 de FORMATO §8.1 (navegação acumulada, vale a ÚLTIMA). Os locais
 * (`where`) são os mesmos de `forEachAction` — o teste `actions.test.ts` confere que as listas
 * daqui cobrem exatamente as ações que `forEachAction` visita. Aninhamento: `childActionLists`.
 */
import {
  childActionLists,
  forEachObject,
  isNavigationAction,
  type Action,
  type ObjectId,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import type { ModuleOutcomeMode } from './types.ts';

/** Rótulo de lista de resultado de módulo/desafio. `other` = resultado com nome (`outcomes`). */
export type OutcomeLabel = 'win' | 'lose' | 'skip' | 'other';

export interface ActionList {
  /** Mesmo vocabulário de `ActionSite.where`. */
  where: string;
  objectId?: ObjectId;
  list: readonly Action[];
  /** A lista inteira depende de condição (objeto oculto/`visibleWhen`/`enabledWhen`, resultado). */
  conditional: boolean;
  /** Por que a lista NUNCA roda em runtime (nada de aresta). */
  inert?: string;
  /** Lista de resultado de `Slide.module`/`Slide.challenge`. */
  outcome?: OutcomeLabel;
  /** `onExit`: navegação ignorada pelo runtime. */
  context: 'normal' | 'onExit';
  /** Lista que não existe no JSON (`tapActions` ausente = `[{ do: 'next' }]`). */
  synthetic?: boolean;
}

export interface SlideListOptions {
  /** `advance.tapAnywhere` efetivo (o slide pede E `player.dialogueTapAdvance` não desliga). */
  tapAnywhere: boolean;
}

const DEFAULT_TAP_ACTIONS: readonly Action[] = [{ do: 'next' }];

/** Motivos de lista inerte (o texto vai para a mensagem de `flow.inertNav`). */
export const INERT = {
  transparent:
    'objeto transparente ao toque (hit "none" nele ou num grupo ancestral, filho de grupo com raster ativo, ou nenhuma folha alcançável)',
  notUi: 'clique em objeto não-ui num slide tapAnywhere (conta como "tocar em qualquer lugar")',
  confirm: 'input.confirm é ignorado em slide tapAnywhere (vai para o toque)',
  noTap: 'tapActions sem tapAnywhere efetivo (nunca roda)',
} as const;

/** Lista inerte porque o slide é `tapAnywhere` (o toque vira "tocar em qualquer lugar"). */
export function isTapAnywhereInert(l: ActionList): boolean {
  return l.inert === INERT.notUi || l.inert === INERT.confirm;
}

/**
 * Grupo com `raster` ativo: é pintado inteiro (é FOLHA para o teste de toque) e os filhos dele não
 * são desenhados nem acertados (`underRaster`/`isLeaf` de `render/src/hit.ts`).
 */
export function isActiveRasterGroup(o: SceneObject): boolean {
  return o.kind === 'group' && o.raster !== undefined && o.raster.stale !== true;
}

/** Folha que o teste de toque enxerga como o próprio objeto (grupo com `raster` ativo é pintado inteiro). */
function isLeaf(o: SceneObject): boolean {
  return o.kind !== 'group' || isActiveRasterGroup(o);
}

/**
 * O toque nunca chega a `o` nem a nada abaixo dele por causa de um grupo ANCESTRAL: `hit: 'none'`
 * (transparente) ou `raster` ativo (o render acerta o próprio grupo e procura a interação dele para
 * CIMA, nunca nos filhos).
 */
function blockedByAncestor(ancestors: readonly SceneObject[]): boolean {
  return ancestors.some((a) => a.hit === 'none' || isActiveRasterGroup(a));
}

function hasInteraction(o: SceneObject, kind: 'click' | 'hover', triggers: ReadonlySet<string>): boolean {
  if (kind === 'hover') return (o.on?.hover?.length ?? 0) > 0;
  return (o.on?.click?.length ?? 0) > 0 || triggers.has(o.id);
}

/**
 * A interação (`click`/`hover`) do objeto `o` pode disparar pelo TOQUE? Mesma regra do hit test
 * (FORMATO §6; `render/src/hit.ts`): o toque acerta uma FOLHA pintada e a interação é procurada
 * nela e depois nos grupos ancestrais (o mais próximo que a tiver vence). Logo a de `o` dispara
 * se existe uma folha na subárvore de `o` tal que:
 * - nenhum nó da raiz até a folha tem `hit: 'none'` (transparente — inclusive grupo ancestral);
 * - nenhum grupo ACIMA de `o` tem `raster` ativo (o render acerta o grupo, não os filhos; o
 *   grupo-raster em si é folha);
 * - nenhum descendente entre a folha e `o` tem a MESMA interação (ele captura o toque);
 * - (`uiOnly`, só clique) algum nó entre a folha e `o` (inclusive os dois) é `ui` — `ui` num
 *   grupo ACIMA de `o` não conta (`uiInChain` do render).
 * Gatilhos de sequência interativa contam como clique. Objeto oculto na base NÃO é inerte (o
 * mundo/timeline pode mostrá-lo; vira condicional).
 */
export function interactionReachable(
  o: SceneObject,
  ancestors: readonly SceneObject[],
  kind: 'click' | 'hover',
  opts: { uiOnly: boolean; triggers: ReadonlySet<string> },
): boolean {
  if (blockedByAncestor(ancestors)) return false;
  const visit = (x: SceneObject, ui: boolean, top: boolean): boolean => {
    if (x.hit === 'none') return false;
    if (!top && hasInteraction(x, kind, opts.triggers)) return false;
    const u = ui || x.ui === true;
    if (isLeaf(x)) return u;
    return x.kind === 'group' && x.children.some((c) => visit(c, u, false));
  };
  return visit(o, !(kind === 'click' && opts.uiOnly), true);
}

/** Gatilhos de sequência interativa do slide (o clique neles é clique de objeto). */
export function interactiveTriggers(slide: Slide): Set<string> {
  return new Set((slide.timeline?.interactive ?? []).map((t) => t.trigger));
}

function gatedConditional(chain: readonly SceneObject[]): boolean {
  return chain.some((x) => x.hidden === true || x.visibleWhen !== undefined || x.enabledWhen !== undefined);
}

/** Listas de nível mais alto de um slide, com o que impede ou condiciona cada uma. */
export function collectActionLists(slide: Slide, opts: SlideListOptions): ActionList[] {
  const out: ActionList[] = [];
  const push = (list: readonly Action[] | undefined, entry: Omit<ActionList, 'list'>): void => {
    if (list) out.push({ ...entry, list });
  };

  // itens de `Slide.choices`: o teclado (`confirm`) ativa o `on.click` do item selecionado mesmo
  // quando o toque não o alcança (FORMATO §5.7) — o clique deles nunca é inerte
  const choiceItems = new Set(slide.choices?.items ?? []);
  const triggers = interactiveTriggers(slide);
  forEachObject(slide.objects, (o, ancestors) => {
    const chain = [...ancestors, o];
    const conditional = gatedConditional(chain);
    const why = (kind: 'click' | 'hover'): string | undefined => {
      if (!interactionReachable(o, ancestors, kind, { uiOnly: false, triggers })) return INERT.transparent;
      if (kind === 'click' && opts.tapAnywhere && !interactionReachable(o, ancestors, kind, { uiOnly: true, triggers }))
        return INERT.notUi;
      return undefined;
    };
    const clickInert = o.on?.click && !choiceItems.has(o.id) ? why('click') : undefined;
    const hoverInert = o.on?.hover ? why('hover') : undefined;
    // links de texto: o dono é a própria forma (folha) — transparente (hit none na cadeia, filha de
    // grupo-raster) ou, no tapAnywhere, sem `ui` nela
    const linkTransparent = o.hit === 'none' || blockedByAncestor(ancestors);
    const linkClickInert = linkTransparent
      ? INERT.transparent
      : opts.tapAnywhere && o.ui !== true
        ? INERT.notUi
        : undefined;
    const linkHoverInert = linkTransparent ? INERT.transparent : undefined;
    const base = { objectId: o.id, conditional, context: 'normal' as const };
    push(o.on?.click, { ...base, where: 'object.click', ...(clickInert ? { inert: clickInert } : {}) });
    push(o.on?.hover, { ...base, where: 'object.hover', ...(hoverInert ? { inert: hoverInert } : {}) });
    if (o.kind === 'shape' && o.text)
      for (const p of o.text.paragraphs)
        for (const r of p.runs) {
          push(r.link?.click, {
            ...base,
            where: 'run.link.click',
            ...(linkClickInert ? { inert: linkClickInert } : {}),
          });
          push(r.link?.hover, {
            ...base,
            where: 'run.link.hover',
            ...(linkHoverInert ? { inert: linkHoverInert } : {}),
          });
        }
    if (o.kind === 'control' && o.control.type === 'textInput')
      push(o.control.onSubmit, { ...base, where: 'control.submit' });
  });

  const tapInert = opts.tapAnywhere ? undefined : INERT.noTap;
  // F6: "Só deixar avançar quando…" (`advance.when`) torna o toque de "qualquer lugar" condicional
  const tapConditional = slide.advance.when !== undefined;
  if (slide.advance.tapActions)
    push(slide.advance.tapActions, {
      where: 'advance.tap',
      conditional: tapConditional,
      context: 'normal',
      ...(tapInert ? { inert: tapInert } : {}),
    });
  else if (opts.tapAnywhere)
    push(DEFAULT_TAP_ACTIONS, {
      where: 'advance.tap',
      conditional: tapConditional,
      context: 'normal',
      synthetic: true,
    });

  push(slide.onEnter, { where: 'slide.onEnter', conditional: false, context: 'normal' });
  push(slide.onExit, { where: 'slide.onExit', conditional: false, context: 'onExit' });
  for (const [name, list] of Object.entries(slide.input ?? {})) {
    const inert = opts.tapAnywhere && name === 'confirm' ? INERT.confirm : '';
    push(list, { where: `slide.input.${name}`, conditional: false, context: 'normal', ...(inert ? { inert } : {}) });
  }
  if (slide.module) {
    const m = slide.module;
    push(m.onWin, { where: 'module.onWin', conditional: true, context: 'normal', outcome: 'win' });
    push(m.onLose, { where: 'module.onLose', conditional: true, context: 'normal', outcome: 'lose' });
    for (const [name, list] of Object.entries(m.outcomes ?? {}))
      push(list, { where: `module.outcomes.${name}`, conditional: true, context: 'normal', outcome: 'other' });
  }
  if (slide.challenge) {
    const c = slide.challenge;
    push(c.onWin, { where: 'challenge.onWin', conditional: true, context: 'normal', outcome: 'win' });
    push(c.onLose, { where: 'challenge.onLose', conditional: true, context: 'normal', outcome: 'lose' });
    push(c.onSkip, { where: 'challenge.onSkip', conditional: true, context: 'normal', outcome: 'skip' });
    for (const [name, list] of Object.entries(c.outcomes ?? {}))
      push(list, { where: `challenge.outcomes.${name}`, conditional: true, context: 'normal', outcome: 'other' });
  }
  // F6 (FORMATO §5.9.1–§5.9.2): cada disparo de temporizador/regra é uma lista de NÍVEL MAIS ALTO. O
  // temporizador sem `when` dispara com certeza se o slide ficar na tela (como o `afterMs`); a regra
  // depende de uma mudança — sempre condicional.
  for (const t of slide.timers ?? [])
    push(t.actions, { where: `slide.timer:${t.id}`, conditional: t.when !== undefined, context: 'normal' });
  for (const w of slide.watches ?? [])
    push(w.actions, { where: `slide.watch:${w.id}`, conditional: true, context: 'normal' });
  return out;
}

/** F6: listas de um slide de HUD que NÃO valem na sobreposição (FORMATO §5.9.4). */
export function ignoredOnHud(l: ActionList): boolean {
  return (
    l.where === 'advance.tap' ||
    l.where.startsWith('slide.timer:') ||
    l.where.startsWith('slide.watch:') ||
    l.where.startsWith('module.') ||
    l.where.startsWith('challenge.')
  );
}

/** O resultado é considerado no modo pedido? */
export function outcomeAllowed(outcome: OutcomeLabel | undefined, mode: ModuleOutcomeMode): boolean {
  if (outcome === undefined || mode === 'all') return true;
  if (mode === 'none') return false;
  return outcome === 'win' || outcome === 'skip';
}

interface LabeledList {
  list: readonly Action[];
  conditional: boolean;
  outcome?: OutcomeLabel;
}

/** `childActionLists` do formato + rótulo (condicional? qual resultado?). */
export function labeledChildLists(a: Action): LabeledList[] {
  return childActionLists(a).map((list): LabeledList => {
    switch (a.do) {
      case 'prompt':
        return { list, conditional: false };
      case 'startModule':
        return { list, conditional: true, outcome: list === a.onWin ? 'win' : list === a.onLose ? 'lose' : 'other' };
      case 'challenge':
        return {
          list,
          conditional: true,
          outcome: list === a.onWin ? 'win' : list === a.onLose ? 'lose' : list === a.onSkip ? 'skip' : 'other',
        };
      default:
        // if/else, giveItem.onFull e qualquer lista nova: condicional
        return { list, conditional: true };
    }
  });
}

/** Ação de navegação candidata a valer quando a lista termina. */
export interface NavCandidate {
  action: Action;
  conditional: boolean;
}

/** Ação que abre a pausa/menu (age na hora; não entra no acumulador). */
export interface MenuCandidate {
  action: Extract<Action, { do: 'pause' } | { do: 'menu' }>;
  conditional: boolean;
}

/** `startModule`/`challenge` com `checkpoint` explícito (o `retry` volta para ele). */
export interface CheckpointCandidate {
  action: Extract<Action, { do: 'startModule' } | { do: 'challenge' }>;
  conditional: boolean;
}

export interface ListNavigation {
  /** Navegações que podem valer (a última incondicional de nível mais alto e as posteriores a ela). */
  effective: NavCandidate[];
  /** Navegações que NUNCA valem (uma incondicional de nível mais alto vem depois). */
  shadowed: NavCandidate[];
  menus: MenuCandidate[];
  checkpoints: CheckpointCandidate[];
}

/**
 * A navegação SEMPRE produz um pedido em runtime? Padrão sem o projeto: tudo menos `lastViewed`
 * (sem histórico não faz nada) e `return { fallback: 'none' }` (pilha vazia não faz nada). O grafo
 * passa a versão com o projeto (alvo inexistente, `prev` no primeiro slide… também não navegam).
 */
export type AlwaysNavigates = (a: Action) => boolean;

export const alwaysNavigatesDefault: AlwaysNavigates = (a) =>
  a.do !== 'lastViewed' && !(a.do === 'return' && a.fallback === 'none');

/**
 * Navegação efetiva de UMA lista de nível mais alto (FORMATO §8.1, regra 3): as navegações vão
 * para um acumulador único (inclusive as das listas aninhadas) e vale a ÚLTIMA executada. Uma
 * navegação de nível mais alto SEM `when` que SEMPRE produz pedido (`always`) é executada depois
 * de tudo o que veio antes, então anula as anteriores; as condicionais — e as que podem não fazer
 * nada em runtime (`prev` no primeiro slide, `lastViewed` sem histórico, alvo inexistente…) — só
 * tornam as anteriores condicionais.
 */
export function listNavigation(
  list: readonly Action[],
  mode: ModuleOutcomeMode,
  always: AlwaysNavigates = alwaysNavigatesDefault,
): ListNavigation {
  let pending: NavCandidate[] = [];
  const shadowed: NavCandidate[] = [];
  const menus: MenuCandidate[] = [];
  const checkpoints: CheckpointCandidate[] = [];
  const visit = (l: readonly Action[], cond: boolean, top: boolean): void => {
    for (const a of l) {
      const c = cond || a.when !== undefined;
      if (isNavigationAction(a)) {
        if (top && a.when === undefined && always(a)) {
          shadowed.push(...pending);
          pending = [];
        } else for (const p of pending) p.conditional = true;
        pending.push({ action: a, conditional: c });
      } else if (a.do === 'pause' || a.do === 'menu') menus.push({ action: a, conditional: c });
      else if ((a.do === 'startModule' || a.do === 'challenge') && a.checkpoint !== undefined)
        checkpoints.push({ action: a, conditional: c });
      for (const child of labeledChildLists(a)) {
        if (!outcomeAllowed(child.outcome, mode)) continue;
        visit(child.list, c || child.conditional, false);
      }
    }
  };
  visit(list, false, true);
  return { effective: pending, shadowed, menus, checkpoints };
}
