/**
 * Painel de Seleção — parte PURA (sem DOM nem React; testada em Node): as linhas da lista (o
 * objeto de CIMA primeiro, como o PowerPoint; filhos de grupo logo abaixo do grupo), os ícones de
 * interação de cada objeto, o filtro por nome, a seleção por clique (Ctrl = alternar, Shift =
 * intervalo), o PLANO de um arrastar-e-soltar (pai + posição na ordem de DESENHO) e o que o RECUSA
 * (entrar/sair de um grupo que passa algo aos filhos no jogo — oculto, animado, com ação… — mudaria
 * o objeto; num slide que troca Transformar com um vizinho, mudaria a transição: `moveBlock` +
 * `morph.ts`). E o que abrir para uma linha escondida aparecer (`revealRow`, Renomear).
 *
 * Tudo lê o slide VISTO (`viewSlide` — docs/EDITOR.md §4.6) e é memoizado pela referência do slide
 * congelado: abrir o painel num slide de 173 objetos não refaz nada que já foi calculado.
 */
import {
  forEachReference,
  type Action,
  type ObjectId,
  type SceneObject,
  type Slide,
  type TextBody,
  type Timeline,
} from '@vnbobo/format';
import { morphBlock, type MorphLink } from './morph.ts';

// ---------------------------------------------------------------------------
// Ícones de interação
// ---------------------------------------------------------------------------

/** O que o objeto faz no jogo (ícones da linha). */
export interface InteractionFlags {
  /** Ação ao clicar/tocar (`on.click`) ou link de trecho com clique. */
  readonly click: boolean;
  /** Ação ao passar o mouse/arrastar o dedo (`on.hover`) ou link de trecho com hover. */
  readonly hover: boolean;
  /** Recebe o toque num slide "Ao tocar em qualquer lugar" (`ui`, FORMATO §5.1). */
  readonly ui: boolean;
  /** Alvo de animação (efeito ou comportamento da timeline principal ou de uma sequência interativa). */
  readonly animated: boolean;
  /** Gatilho de uma sequência interativa (tocar nele dispara animações). */
  readonly trigger: boolean;
}

export const NO_FLAGS: InteractionFlags = Object.freeze({
  click: false,
  hover: false,
  ui: false,
  animated: false,
  trigger: false,
});

const has = (list: readonly Action[] | undefined): boolean => !!list && list.length > 0;

function textLinks(text: TextBody | undefined): { click: boolean; hover: boolean } {
  let click = false;
  let hover = false;
  for (const p of text?.paragraphs ?? []) {
    for (const r of p.runs) {
      if (has(r.link?.click)) click = true;
      if (has(r.link?.hover)) hover = true;
    }
  }
  return { click, hover };
}

/** Objetos-alvo e gatilhos da timeline de um slide. */
function timelineTargets(tl: Timeline | undefined): { animated: Set<ObjectId>; triggers: Set<ObjectId> } {
  const animated = new Set<ObjectId>();
  const triggers = new Set<ObjectId>();
  const groups = (list: Timeline['main']): void => {
    for (const g of list) {
      for (const e of g.effects) {
        animated.add(e.target.object);
        for (const b of e.behaviors) if (b.target) animated.add(b.target.object);
      }
    }
  };
  if (tl) {
    groups(tl.main);
    for (const q of tl.interactive ?? []) {
      triggers.add(q.trigger);
      groups(q.groups);
    }
  }
  return { animated, triggers };
}

const flagsMemo = new WeakMap<Slide, ReadonlyMap<ObjectId, InteractionFlags>>();

/** Ícones de interação de cada objeto do slide (inclusive filhos de grupos). Memoizado por slide. */
export function interactionFlags(slide: Slide): ReadonlyMap<ObjectId, InteractionFlags> {
  const memo = flagsMemo.get(slide);
  if (memo) return memo;
  const { animated, triggers } = timelineTargets(slide.timeline);
  const out = new Map<ObjectId, InteractionFlags>();
  const walk = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      const links = o.kind === 'shape' ? textLinks(o.text) : { click: false, hover: false };
      const f: InteractionFlags = {
        click: has(o.on?.click) || links.click,
        hover: has(o.on?.hover) || links.hover,
        ui: o.ui === true,
        animated: animated.has(o.id),
        trigger: triggers.has(o.id),
      };
      out.set(o.id, f.click || f.hover || f.ui || f.animated || f.trigger ? Object.freeze(f) : NO_FLAGS);
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  if (Object.isFrozen(slide)) flagsMemo.set(slide, out);
  return out;
}

// ---------------------------------------------------------------------------
// Linhas da lista
// ---------------------------------------------------------------------------

/** Uma linha do painel: um objeto (o de cima primeiro). */
export interface PaneRow {
  readonly id: ObjectId;
  readonly object: SceneObject;
  /** Nível (0 = topo do slide). */
  readonly depth: number;
  /** Grupo pai (`null` = slide). */
  readonly parent: ObjectId | null;
  /** Posição na lista do pai na ORDEM DE DESENHO (0 = o de baixo). */
  readonly index: number;
  /** Grupos acima, do topo para baixo. */
  readonly ancestors: readonly ObjectId[];
  /** Algum grupo acima está oculto (a linha aparece esmaecida, como no PowerPoint). */
  readonly hiddenByAncestor: boolean;
  /** Algum grupo acima está travado. */
  readonly lockedByAncestor: boolean;
  readonly flags: InteractionFlags;
}

/** Todas as linhas de um slide (grupos expandidos) + índice por ID. */
export interface PaneTree {
  readonly rows: readonly PaneRow[];
  readonly byId: ReadonlyMap<ObjectId, PaneRow>;
  /** Posição de cada objeto numa travessia em ordem de DESENHO (de baixo para cima, grupos com os filhos). */
  readonly drawRank: ReadonlyMap<ObjectId, number>;
}

const treeMemo = new WeakMap<Slide, PaneTree>();

/** Linhas do slide visto (o de cima primeiro; filhos logo abaixo do grupo). Memoizado por slide. */
export function paneTree(slide: Slide): PaneTree {
  const memo = treeMemo.get(slide);
  if (memo) return memo;
  const flags = interactionFlags(slide);
  const rows: PaneRow[] = [];
  const byId = new Map<ObjectId, PaneRow>();
  const walk = (
    list: readonly SceneObject[],
    parent: ObjectId | null,
    ancestors: readonly ObjectId[],
    depth: number,
    hiddenAbove: boolean,
    lockedAbove: boolean,
  ): void => {
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i] as SceneObject;
      const row: PaneRow = {
        id: o.id,
        object: o,
        depth,
        parent,
        index: i,
        ancestors,
        hiddenByAncestor: hiddenAbove,
        lockedByAncestor: lockedAbove,
        flags: flags.get(o.id) ?? NO_FLAGS,
      };
      rows.push(row);
      byId.set(o.id, row);
      if (o.kind === 'group') {
        walk(
          o.children,
          o.id,
          [...ancestors, o.id],
          depth + 1,
          hiddenAbove || o.hidden === true,
          lockedAbove || o.locked === true,
        );
      }
    }
  };
  walk(slide.objects, null, [], 0, false, false);
  const drawRank = new Map<ObjectId, number>();
  let rank = 0;
  const draw = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      drawRank.set(o.id, rank++);
      if (o.kind === 'group') draw(o.children);
    }
  };
  draw(slide.objects);
  const tree: PaneTree = { rows, byId, drawRank };
  if (Object.isFrozen(slide)) treeMemo.set(slide, tree);
  return tree;
}

/** Nome comparável (sem acento, sem caixa). */
export function normalizeName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim();
}

export interface RowFilter {
  /** Grupos recolhidos (os filhos não aparecem). */
  readonly collapsed?: ReadonlySet<ObjectId>;
  /** Filtro por nome (sem acento/caixa). Com filtro, os grupos aparecem abertos. */
  readonly filter?: string;
}

/**
 * Linhas VISÍVEIS: sem filtro, tira os filhos de grupos recolhidos; com filtro, mostra os objetos
 * cujo nome contém o texto e os grupos acima deles (para dar o contexto), ignorando o recolhimento.
 */
export function visibleRows(tree: PaneTree, opts: RowFilter = {}): readonly PaneRow[] {
  const q = normalizeName(opts.filter ?? '');
  if (q) {
    const keep = new Set<ObjectId>();
    for (const r of tree.rows) {
      if (!normalizeName(r.object.name).includes(q)) continue;
      keep.add(r.id);
      for (const a of r.ancestors) keep.add(a);
    }
    return tree.rows.filter((r) => keep.has(r.id));
  }
  const collapsed = opts.collapsed;
  if (!collapsed || collapsed.size === 0) return tree.rows;
  return tree.rows.filter((r) => !r.ancestors.some((a) => collapsed.has(a)));
}

/**
 * O que mudar no filtro/recolhimento para a linha `id` APARECER (Renomear pela Pesquisa ou pelo menu
 * num objeto que o filtro esconde ou que está num grupo recolhido): o filtro sai se esconde a linha;
 * os grupos recolhidos acima dela abrem. `null` = já aparece (ou não está no slide).
 */
export function revealRow(
  tree: PaneTree,
  view: { readonly filter: string; readonly collapsed: readonly ObjectId[] },
  id: ObjectId,
): { filter?: string; collapsed?: ObjectId[] } | null {
  const row = tree.byId.get(id);
  if (!row) return null;
  const out: { filter?: string; collapsed?: ObjectId[] } = {};
  const filtered = normalizeName(view.filter) !== '';
  if (filtered && !visibleRows(tree, { filter: view.filter }).includes(row)) out.filter = '';
  // com filtro (que mostra a linha) os grupos aparecem abertos; sem ele, abre os recolhidos acima
  if (!filtered || out.filter !== undefined) {
    const above = new Set(row.ancestors);
    if (view.collapsed.some((c) => above.has(c))) out.collapsed = view.collapsed.filter((c) => !above.has(c));
  }
  return out.filter !== undefined || out.collapsed ? out : null;
}

/** A linha bate com o filtro (para destacar o nome)? */
export function matchesFilter(row: PaneRow, filter: string): boolean {
  const q = normalizeName(filter);
  return !q || normalizeName(row.object.name).includes(q);
}

// ---------------------------------------------------------------------------
// Seleção por clique (Ctrl alterna, Shift = intervalo) — como no PowerPoint
// ---------------------------------------------------------------------------

/**
 * Um objeto e um grupo acima dele não ficam selecionados juntos (mover os dois moveria o filho duas
 * vezes): ao acrescentar `id`, saem os ancestrais e os descendentes dele.
 */
function addExclusive(tree: PaneTree, current: readonly ObjectId[], id: ObjectId): ObjectId[] {
  const row = tree.byId.get(id);
  const ancestors = new Set(row?.ancestors ?? []);
  const out = current.filter((x) => x !== id && !ancestors.has(x) && !tree.byId.get(x)?.ancestors.includes(id));
  out.push(id);
  return out;
}

export interface ClickMods {
  /** Ctrl (ou Cmd): alterna o objeto na seleção. */
  readonly toggle?: boolean;
  /** Shift: intervalo desde a âncora (a linha clicada antes). */
  readonly range?: boolean;
}

/**
 * Seleção depois de clicar na linha `id`. `anchor` = a última linha clicada sem Shift (início do
 * intervalo); `rows` = as linhas visíveis (o intervalo é o que se vê, como no Explorador).
 */
export function clickSelection(
  tree: PaneTree,
  rows: readonly PaneRow[],
  current: readonly ObjectId[],
  id: ObjectId,
  mods: ClickMods,
  anchor: ObjectId | null,
): ObjectId[] {
  if (mods.range && anchor && anchor !== id) {
    const a = rows.findIndex((r) => r.id === anchor);
    const b = rows.findIndex((r) => r.id === id);
    if (a >= 0 && b >= 0) {
      let out: ObjectId[] = mods.toggle ? [...current] : [];
      // da âncora para o clicado: a âncora fica em 1º (é a "âncora" do Alinhar, como no PowerPoint)
      const dir = a < b ? 1 : -1;
      for (let i = a; i !== b + dir; i += dir) {
        const r = rows[i] as PaneRow;
        // um grupo e o filho dele no mesmo intervalo: fica o GRUPO (o de nível mais alto)
        if (r.ancestors.some((x) => out.includes(x))) continue;
        out = addExclusive(tree, out, r.id);
      }
      return out;
    }
  }
  if (mods.toggle) {
    return current.includes(id) ? current.filter((x) => x !== id) : addExclusive(tree, current, id);
  }
  return [id];
}

/** Linha seguinte/anterior para ↑/↓ (a partir da última selecionada que está visível). */
export function stepRow(rows: readonly PaneRow[], current: readonly ObjectId[], dir: 1 | -1): ObjectId | null {
  if (!rows.length) return null;
  const last = current[current.length - 1];
  const at = last ? rows.findIndex((r) => r.id === last) : -1;
  if (at < 0) return (dir > 0 ? rows[0] : rows[rows.length - 1])?.id ?? null;
  const next = Math.max(0, Math.min(rows.length - 1, at + dir));
  return rows[next]?.id ?? null;
}

// ---------------------------------------------------------------------------
// Arrastar e soltar: onde cai e o que muda
// ---------------------------------------------------------------------------

/** Metade da linha onde o ponteiro está: `before` = acima dela na lista (= POR CIMA no desenho). */
export type DropSide = 'before' | 'after';

/**
 * Destino de um soltar: o pai e a posição na lista dele (ordem de DESENHO, contando os objetos de
 * ANTES da mudança) — `index` = quantos ficam POR BAIXO do que é solto.
 */
export interface DropTarget {
  readonly parent: ObjectId | null;
  readonly index: number;
  /** Nível em que a linha de inserção é desenhada (recuo). */
  readonly depth: number;
}

/**
 * Onde cai um soltar sobre a linha `over` (índice em `rows`), na metade `side`; `'end'` = abaixo de
 * tudo (o de BAIXO de todos, no slide). Regra (como uma árvore do Explorador):
 * - metade de cima: acima da linha, no MESMO pai (por cima dela no desenho);
 * - metade de baixo de um grupo ABERTO com filhos: dentro dele, como o filho de cima;
 * - metade de baixo de outra linha: abaixo dela, no mesmo pai (por baixo no desenho).
 */
export function dropTarget(
  rows: readonly PaneRow[],
  over: number | 'end',
  side: DropSide,
  collapsed: ReadonlySet<ObjectId> = new Set(),
): DropTarget | null {
  if (over === 'end') return { parent: null, index: 0, depth: 0 };
  const r = rows[over];
  if (!r) return null;
  if (side === 'before') return { parent: r.parent, index: r.index + 1, depth: r.depth };
  const o = r.object;
  if (o.kind === 'group' && o.children.length > 0 && !collapsed.has(o.id)) {
    return { parent: o.id, index: o.children.length, depth: r.depth + 1 };
  }
  return { parent: r.parent, index: r.index, depth: r.depth };
}

/** Resultado do plano de um soltar (argumentos do `reparentObjects` do E01 + a ordem esperada). */
export interface MovePlan {
  /** Pai de destino (`null` = slide). */
  readonly parent: ObjectId | null;
  /**
   * Posição na lista do destino ANTES de tirar os movidos (= a linha de inserção; a convenção do
   * `reparentObjects`): os movidos entram juntos ali, na ordem de desenho que já tinham entre si.
   */
  readonly index: number;
  /** Objetos movidos (sem os que já vão dentro de um grupo movido), na ordem de desenho. */
  readonly ids: readonly ObjectId[];
  /** Todos já estão no destino: só a ordem muda (sem reparentar). */
  readonly sameParent: boolean;
  /** Ordem final da lista do destino (IDs, ordem de desenho). */
  readonly order: readonly ObjectId[];
}

/** O destino fica DENTRO de um dos arrastados (um grupo dentro dele mesmo ou de um filho dele)? */
export function dropsInside(tree: PaneTree, ids: readonly ObjectId[], target: DropTarget): boolean {
  if (target.parent === null) return false;
  const set = new Set(ids);
  if (set.has(target.parent)) return true;
  return (tree.byId.get(target.parent)?.ancestors ?? []).some((a) => set.has(a));
}

/**
 * Planeja soltar `ids` em `target`. `null` = soltar sem efeito ou impossível (um grupo dentro de
 * si mesmo ou de um filho dele).
 */
export function planMove(tree: PaneTree, slide: Slide, ids: readonly ObjectId[], target: DropTarget): MovePlan | null {
  const known = ids.filter((id) => tree.byId.has(id));
  const set = new Set(known);
  // um filho cujo grupo também vai junto viaja dentro do grupo
  const moving = known.filter((id) => !(tree.byId.get(id) as PaneRow).ancestors.some((a) => set.has(a)));
  if (!moving.length) return null;
  if (target.parent !== null) {
    if (set.has(target.parent)) return null;
    const p = tree.byId.get(target.parent);
    if (!p || p.object.kind !== 'group') return null;
    if (p.ancestors.some((a) => set.has(a))) return null;
  }
  const rank = tree.drawRank;
  moving.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  const movingSet = new Set(moving);
  const list =
    target.parent === null
      ? slide.objects
      : ((tree.byId.get(target.parent) as PaneRow).object as Extract<SceneObject, { kind: 'group' }>).children;
  const at = Math.max(0, Math.min(target.index, list.length));
  const below = list.slice(0, at).filter((o) => !movingSet.has(o.id));
  const above = list.slice(at).filter((o) => !movingSet.has(o.id));
  const order = [...below.map((o) => o.id), ...moving, ...above.map((o) => o.id)];
  const sameParent = moving.every((id) => (tree.byId.get(id) as PaneRow).parent === target.parent);
  if (sameParent && order.every((id, i) => list[i]?.id === id)) return null; // já está assim
  return { parent: target.parent, index: at, ids: moving, sameParent, order };
}

// ---------------------------------------------------------------------------
// Entrar/sair de grupo SEM mudar o jogo: o que um grupo passa aos de dentro
// ---------------------------------------------------------------------------

/**
 * O que um GRUPO passa aos objetos de dentro, no jogo ou no desenho. Entrar num grupo assim (ou sair
 * dele) muda o objeto mesmo com a matriz de mundo igual — o `reparentObjects` garante só a POSIÇÃO:
 * - `hidden`: o grupo começa oculto (os de dentro aparecem e somem JUNTO com ele);
 * - `condition`: `visibleWhen`/`enabledWhen` (visível/ativo só sob uma condição);
 * - `action`: ação ao clicar/passar o mouse (tocar num de dentro dispara a do grupo);
 * - `ui`: recebe o toque num slide "Ao tocar em qualquer lugar";
 * - `hit`: área de toque própria (`hit` ≠ `auto`: a caixa inteira, ou nada);
 * - `effects`: efeito do grupo (câmera 3D, sombra, brilho…) aplicado aos de dentro;
 * - `raster`: o grupo é desenhado como UMA imagem pronta;
 * - `animated`: alvo de animação (os de dentro se movem/somem com ela);
 * - `trigger`: gatilho de uma sequência interativa (tocar num de dentro a dispara);
 * - `referenced`: citado por uma ação, escolha ou zona de toque (mostrar/ocultar/mover o grupo);
 * - `identity`: o "mesmo" objeto em outros slides (Transformar, ocultar "em todo lugar").
 */
export type GroupTrait =
  | 'hidden'
  | 'condition'
  | 'action'
  | 'ui'
  | 'hit'
  | 'effects'
  | 'raster'
  | 'animated'
  | 'trigger'
  | 'referenced'
  | 'identity';

/**
 * Traços que dependem da CAIXA do grupo (centro de giro/escala da animação, perspectiva do 3D, área de
 * toque, destino de um "mover", imagem pronta): valem também quando o objeto só passa de um subgrupo
 * para outro DENTRO do grupo — o `reparentObjects` recalcula a caixa dos grupos acima.
 */
export const BOX_TRAITS: ReadonlySet<GroupTrait> = new Set<GroupTrait>([
  'hit',
  'effects',
  'raster',
  'animated',
  'referenced',
  'identity',
]);

interface SlideRefSets {
  /** Alvos de efeitos/comportamentos e de `build` da timeline. */
  readonly animated: ReadonlySet<ObjectId>;
  /** Gatilhos de sequências interativas. */
  readonly triggers: ReadonlySet<ObjectId>;
  /** Citados fora da timeline: ações, escolhas, zona de toque. */
  readonly other: ReadonlySet<ObjectId>;
}

const refsMemo = new WeakMap<Slide, SlideRefSets>();

/** Quem é citado no slide (`forEachReference` do formato: a lista única de "onde há ID"). Memoizado. */
function slideRefSets(slide: Slide): SlideRefSets {
  const memo = refsMemo.get(slide);
  if (memo) return memo;
  const animated = new Set<ObjectId>();
  const triggers = new Set<ObjectId>();
  const other = new Set<ObjectId>();
  forEachReference(slide, (ref) => {
    if (ref.definition || ref.kind !== 'object') return;
    if (ref.where === 'timeline.trigger') triggers.add(ref.id);
    else if (ref.where.startsWith('timeline.')) animated.add(ref.id);
    else other.add(ref.id);
  });
  const out: SlideRefSets = { animated, triggers, other };
  if (Object.isFrozen(slide)) refsMemo.set(slide, out);
  return out;
}

/** Traços de um grupo, na ordem da mensagem. Vazio = grupo "neutro" (entrar/sair só muda a ordem). */
export function groupTraits(slide: Slide, group: SceneObject): readonly GroupTrait[] {
  if (group.kind !== 'group') return [];
  const refs = slideRefSets(slide);
  const out: GroupTrait[] = [];
  if (group.hidden === true) out.push('hidden');
  if (group.visibleWhen !== undefined || group.enabledWhen !== undefined) out.push('condition');
  if (has(group.on?.click) || has(group.on?.hover)) out.push('action');
  if (group.ui === true) out.push('ui');
  if (group.hit !== undefined && group.hit !== 'auto') out.push('hit');
  if (group.effects && Object.values(group.effects).some((v) => v !== undefined)) out.push('effects');
  if (group.raster) out.push('raster');
  if (refs.animated.has(group.id)) out.push('animated');
  if (refs.triggers.has(group.id)) out.push('trigger');
  if (refs.other.has(group.id)) out.push('referenced');
  if (group.identity) out.push('identity');
  return out;
}

/** Por que um soltar é recusado. */
export interface MoveBlock {
  /** O objeto que mudaria. */
  readonly object: ObjectId;
  /** O grupo responsável. */
  readonly group: ObjectId;
  /** Traço do grupo, ou `morph` = a transição Transformar com um vizinho mudaria (`morph.ts`). */
  readonly trait: GroupTrait | 'morph';
  /**
   * `leave` = o objeto sairia do grupo; `enter` = entraria nele; `inside` = continua dentro, mas a
   * caixa do grupo seria recalculada (passa de um subgrupo para outro).
   */
  readonly how: 'leave' | 'enter' | 'inside';
  /** Só em `morph`: o vizinho com quem o slide troca Transformar. */
  readonly morph?: Pick<MorphLink, 'slide' | 'role' | 'label'>;
}

/**
 * Recusa de um soltar que mudaria o objeto no JOGO (decisão do E07, revisão de 14/10): mudar de pai
 * só pode quando nenhum grupo da cadeia que o objeto deixa ou ganha passa algo aos de dentro
 * (`groupTraits`) e nenhum grupo que continua acima depende da caixa (`BOX_TRAITS`) — e, num slide
 * que troca Transformar com um vizinho (`links`, de `morphLinks`), quando o plano do Morph não muda
 * (`morphBlock`; 2ª revisão de 14/10). No mesmo pai (só a ordem de desenho) nunca recusa. Cita o
 * grupo mais próximo do objeto. `null` = pode.
 */
export function moveBlock(
  tree: PaneTree,
  slide: Slide,
  plan: MovePlan,
  links: readonly MorphLink[] = [],
): MoveBlock | null {
  if (plan.sameParent) return null;
  const target = plan.parent === null ? undefined : tree.byId.get(plan.parent);
  const newChain: readonly ObjectId[] = target ? [...target.ancestors, target.id] : [];
  const inNew = new Set(newChain);
  const traitsOf = (id: ObjectId): readonly GroupTrait[] => {
    const r = tree.byId.get(id);
    return r ? groupTraits(slide, r.object) : [];
  };
  const changing = plan.ids
    .map((id) => tree.byId.get(id))
    .filter((r): r is PaneRow => r !== undefined && r.parent !== plan.parent);
  // 1) sair ou entrar de um grupo que passa algo aos de dentro
  for (const r of changing) {
    const inOld = new Set(r.ancestors);
    for (const g of [...r.ancestors].reverse()) {
      const t = inNew.has(g) ? undefined : traitsOf(g)[0];
      if (t) return { object: r.id, group: g, trait: t, how: 'leave' };
    }
    for (const g of [...newChain].reverse()) {
      const t = inOld.has(g) ? undefined : traitsOf(g)[0];
      if (t) return { object: r.id, group: g, trait: t, how: 'enter' };
    }
  }
  // 2) grupos que continuam acima, mas têm a caixa recalculada
  for (const r of changing) {
    for (const g of [...r.ancestors].reverse()) {
      const t = inNew.has(g) ? traitsOf(g).find((x) => BOX_TRAITS.has(x)) : undefined;
      if (t) return { object: r.id, group: g, trait: t, how: 'inside' };
    }
  }
  // 3) Transformar com um vizinho: o runtime casa só os de TOPO, o grupo inteiro como unidade
  if (links.length && changing.length) {
    const hit = morphBlock(
      slide,
      plan,
      changing.map((r) => r.id),
      links,
    );
    if (hit) {
      // o de topo de cada um antes (o grupo de cima, ou ele mesmo) e depois (idem no destino)
      const oldTop = (r: PaneRow): ObjectId => r.ancestors[0] ?? r.id;
      const newTop = (r: PaneRow): ObjectId => newChain[0] ?? r.id;
      const r = changing.find((x) => oldTop(x) === hit.unit || newTop(x) === hit.unit) ?? (changing[0] as PaneRow);
      const morph = { slide: hit.link.slide, role: hit.link.role, label: hit.link.label };
      if (r.parent !== null && plan.parent !== null && oldTop(r) === newTop(r))
        return { object: r.id, group: oldTop(r), trait: 'morph', how: 'inside', morph };
      if (plan.parent !== null && (r.parent === null || (hit.unit === newTop(r) && hit.unit !== oldTop(r))))
        return { object: r.id, group: plan.parent, trait: 'morph', how: 'enter', morph };
      return { object: r.id, group: r.parent ?? oldTop(r), trait: 'morph', how: 'leave', morph };
    }
  }
  return null;
}

/** O traço em poucas palavras (sombra do arrasto). */
const TRAIT_SHORT: Readonly<Record<GroupTrait, string>> = {
  hidden: 'oculto',
  condition: 'com condição',
  action: 'com ação',
  ui: 'recebe o toque',
  hit: 'com área de toque',
  effects: 'com efeito 3D/sombra',
  raster: 'desenhado como imagem',
  animated: 'animado',
  trigger: 'gatilho de animação',
  referenced: 'usado por uma ação',
  identity: 'presente em outros slides',
};

/** O traço numa frase (barra de mensagens): "o grupo “Carta1” começa oculto no jogo". */
const TRAIT_LONG: Readonly<Record<GroupTrait, string>> = {
  hidden: 'começa oculto no jogo',
  condition: 'só aparece ou funciona sob uma condição',
  action: 'tem ação ao clicar ou passar o mouse',
  ui: 'recebe o toque',
  hit: 'tem área de toque própria',
  effects: 'tem efeito de grupo (3D, sombra, brilho…)',
  raster: 'é desenhado como uma imagem só',
  animated: 'tem animação',
  trigger: 'dispara animações ao ser tocado',
  referenced: 'é usado por uma ação, escolha ou zona de toque',
  identity: 'é o mesmo objeto em outros slides',
};

/** Textos de um soltar recusado: `short` = sombra do arrasto; `long` = barra de mensagens. */
export function moveBlockText(tree: PaneTree, block: MoveBlock): { short: string; long: string } {
  const name = (id: ObjectId): string => `“${tree.byId.get(id)?.object.name || '(sem nome)'}”`;
  const g = name(block.group);
  const o = name(block.object);
  if (block.trait === 'morph') return morphBlockText(block, g, o);
  const s = TRAIT_SHORT[block.trait];
  const l = TRAIT_LONG[block.trait];
  if (block.how === 'leave')
    return {
      short: `não sai de ${g} (${s})`,
      long: `Não dá para tirar ${o} do grupo ${g}: o grupo ${l}, e fora dele ${o} mudaria no jogo.`,
    };
  if (block.how === 'enter')
    return {
      short: `não entra em ${g} (${s})`,
      long: `Não dá para pôr ${o} no grupo ${g}: o grupo ${l}, e dentro dele ${o} mudaria no jogo.`,
    };
  return {
    short: `não troca de grupo dentro de ${g} (${s})`,
    long: `Não dá para levar ${o} para outro grupo dentro de ${g}: o grupo ${l}, e o tamanho dele mudaria (o jogo ficaria diferente).`,
  };
}

/** Textos da recusa pelo Transformar: com quem o slide troca a transição e por que ela mudaria. */
function morphBlockText(block: MoveBlock, g: string, o: string): { short: string; long: string } {
  const m = block.morph;
  const label = m?.label ?? 'outro slide';
  const why =
    m?.role === 'from'
      ? `este slide entra com a transição Transformar vindo do ${label}`
      : m?.role === 'to'
        ? `o ${label} entra com a transição Transformar vindo deste`
        : `o ${label} ainda está carregando e pode entrar com a transição Transformar (tente de novo em instantes)`;
  const tail = 'o Transformar leva cada objeto de fora de grupo, e cada grupo inteiro, como uma peça só';
  if (block.how === 'leave')
    return {
      short: `não sai de ${g} (Transformar)`,
      long: `Não dá para tirar ${o} do grupo ${g}: ${why}, e ${tail} — fora dele ${o} mudaria a transição.`,
    };
  if (block.how === 'enter')
    return {
      short: `não entra em ${g} (Transformar)`,
      long: `Não dá para pôr ${o} no grupo ${g}: ${why}, e ${tail} — dentro dele ${o} mudaria a transição.`,
    };
  return {
    short: `não troca de grupo dentro de ${g} (Transformar)`,
    long: `Não dá para levar ${o} para outro grupo dentro de ${g}: ${why}, e ${tail} — a transição mudaria.`,
  };
}
