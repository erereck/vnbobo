/**
 * Índice de navegação do projeto + semântica de `next`/`prev`/`first`/`last`
 * (compartilhada por runtime e verificador para não divergirem).
 *
 * ORDEM: capítulos na ordem de `project.chapters`; dentro deles, seções e slides na
 * ordem de `Section.slides`. `next`/`prev` NÃO atravessam capítulos.
 *
 * REGRAS (comportamento do PowerPoint + DECISOES #18b):
 * - `next` a partir de um slide VISÍVEL: próximo slide visível do capítulo (pula ocultos).
 * - `next` a partir de um slide OCULTO: o slide seguinte, mesmo oculto (Interseçãoquest).
 * - `prev`: simétrico.
 * - Sem destino (fim/início do capítulo): `null` → o runtime aplica `Chapter.onEnd` ao `next`
 *   no último slide (`endShow`, padrão, ou `loop` = `chapter.start`) e trata `prev` no
 *   primeiro como "não faz nada".
 * - `first`/`last`: primeiro/último slide VISÍVEL do capítulo (ou o primeiro/último, se
 *   todos forem ocultos). O auto-avanço é sempre `next`.
 * - A LOCALIZAÇÃO de um slide é `location` (os IDs são opacos: o prefixo é só a origem).
 *
 * F6 — "Mostrar na sequência só quando…" (`Slide.showWhen`, cópia em `Section.conditional`; FORMATO
 * §5.9.3): o predicado `skip` (opcional; o runtime passa a avaliação — a função continua PURA) faz a
 * navegação sequencial pular, como um oculto, todo slide VISÍVEL com a condição falsa. Normativo:
 * - um slide pulado conta como oculto só como DESTINO: a regra "a partir de oculto = o seguinte" vale
 *   só para `Section.hidden` — um slide com `showWhen` falso em que se entrou por `goto` NÃO conta
 *   como oculto (o `next` dele pula ocultos e pulados);
 * - a partir de um OCULTO, `next`/`prev` continuam sendo o vizinho imediato, sem consultar `skip`
 *   (a cadeia de ocultos é navegação explícita, como o `goto` — o mesmo vale para "mesmo oculto");
 * - oculto + `showWhen`: o oculto vence (o `skip` nem é consultado para ele);
 * - todos pulados até o fim: `null` (→ `Chapter.onEnd`, como hoje); `first`/`last` sem nenhum
 *   visível e não pulado: o primeiro/último slide do capítulo (o mesmo recurso de hoje).
 */
import type { ChapterId, ExprSource, SectionId, SlideId } from './types/common.ts';
import type { Project, Section } from './types/project.ts';
import type { Slide } from './types/slide.ts';

export interface SlideLocation {
  chapter: ChapterId;
  section: SectionId;
  /** Posição dentro do capítulo (0-based). */
  index: number;
}

export interface ProjectIndex {
  /** Slides de cada capítulo, na ordem. */
  readonly chapterSlides: ReadonlyMap<ChapterId, readonly SlideId[]>;
  readonly location: ReadonlyMap<SlideId, SlideLocation>;
  /** Slides ocultos. */
  readonly hidden: Set<SlideId>;
  /** F6: `showWhen` dos slides (de `Section.conditional`), para o `skip` do runtime. */
  readonly conditional: ReadonlyMap<SlideId, ExprSource>;
}

/** Índice a partir de `project.json` (ocultos vêm de `Section.hidden`; `extraHidden` soma outros). */
export function buildProjectIndex(
  project: Pick<Project, 'chapters'>,
  extraHidden: Iterable<SlideId> = [],
): ProjectIndex {
  const chapterSlides = new Map<ChapterId, SlideId[]>();
  const location = new Map<SlideId, SlideLocation>();
  const hidden = new Set<SlideId>(extraHidden);
  const conditional = new Map<SlideId, ExprSource>();
  for (const ch of project.chapters) {
    const list: SlideId[] = [];
    for (const sec of ch.sections) {
      for (const id of sec.hidden ?? []) hidden.add(id);
      for (const [id, cond] of Object.entries(sec.conditional ?? {})) conditional.set(id, cond);
      for (const id of sec.slides) {
        location.set(id, { chapter: ch.id, section: sec.id, index: list.length });
        list.push(id);
      }
    }
    chapterSlides.set(ch.id, list);
  }
  return { chapterSlides, location, hidden, conditional };
}

export type SequentialNav = 'next' | 'prev' | 'first' | 'last';

/** Opções da navegação sequencial (F6). */
export interface SequentialOptions {
  /**
   * `true` = a navegação SEQUENCIAL pula este slide (o `showWhen` dele está falso agora). Só é
   * consultado para slides VISÍVEIS candidatos a destino (ver regras no topo). Ausente = nenhum pulado.
   */
  skip?: (id: SlideId) => boolean;
}

/** Resolve navegação sequencial a partir de `from`. `null` = sem destino. */
export function resolveSequential(
  index: ProjectIndex,
  from: SlideId,
  nav: SequentialNav,
  opts: SequentialOptions = {},
): SlideId | null {
  const loc = index.location.get(from);
  if (!loc) return null;
  const list = index.chapterSlides.get(loc.chapter) ?? [];
  const skip = opts.skip;
  const shown = (id: SlideId): boolean => !index.hidden.has(id) && !(skip?.(id) ?? false);
  switch (nav) {
    case 'next': {
      if (index.hidden.has(from)) return list[loc.index + 1] ?? null;
      for (let i = loc.index + 1; i < list.length; i++) if (shown(list[i] as SlideId)) return list[i] as SlideId;
      return null;
    }
    case 'prev': {
      if (index.hidden.has(from)) return list[loc.index - 1] ?? null;
      for (let i = loc.index - 1; i >= 0; i--) if (shown(list[i] as SlideId)) return list[i] as SlideId;
      return null;
    }
    case 'first':
      return list.find(shown) ?? list[0] ?? null;
    case 'last':
      return [...list].reverse().find(shown) ?? list[list.length - 1] ?? null;
  }
}

/**
 * O `skip` do `resolveSequential` a partir do índice: pula o slide cuja cópia `Section.conditional`
 * avalia FALSA agora. `isTrue` = a avaliação do runtime no estado ATUAL (síncrona). Normativo: uma
 * condição que FALHA ao avaliar é registrada e ignorada — o slide NÃO é pulado (conteúdo nunca some
 * por expressão quebrada): `isTrue` devolve `true` nesse caso.
 */
export function conditionalSkip(index: ProjectIndex, isTrue: (cond: ExprSource) => boolean): (id: SlideId) => boolean {
  return (id) => {
    const cond = index.conditional.get(id);
    return cond !== undefined && !isTrue(cond);
  };
}

/** Busca de slide para `syncSectionCopies`: registro por ID, mapa ou função. */
export type SlideLookupFor<T> =
  ((id: SlideId) => T | undefined) | ReadonlyMap<SlideId, T> | Readonly<Record<SlideId, T | undefined>>;

function lookupOf<T>(src: SlideLookupFor<T>): (id: SlideId) => T | undefined {
  if (typeof src === 'function') return src;
  if (src instanceof Map) return (id) => src.get(id);
  const rec = src as Readonly<Record<SlideId, T | undefined>>;
  return (id) => (Object.hasOwn(rec, id) ? rec[id] : undefined);
}

/**
 * Deriva as CÓPIAS de uma seção a partir dos slides (F6; o `syncHidden` do editor, generalizado):
 * `Section.hidden` = os slides ocultos (na ordem da seção) e `Section.conditional` = os `showWhen` dos
 * slides (ocultos inclusive). MUTA a seção (serve a um rascunho do immer) e só ESCREVE o que mudou
 * (nada de patch à toa); vazio = o campo sai. Slide que a busca não conhece (seção ainda não
 * carregada): a cópia atual dele é MANTIDA. Devolve `true` se mudou algo.
 */
export function syncSectionCopies(
  section: Section,
  slidesById: SlideLookupFor<Pick<Slide, 'hidden' | 'showWhen'>>,
): boolean {
  const find = lookupOf(slidesById);
  const prevHidden = new Set(section.hidden ?? []);
  const prevCond = section.conditional ?? {};
  const hidden: SlideId[] = [];
  const conditional: Record<SlideId, ExprSource> = {};
  for (const id of section.slides) {
    const s = find(id);
    if (!s) {
      if (prevHidden.has(id)) hidden.push(id);
      const c = Object.hasOwn(prevCond, id) ? prevCond[id] : undefined;
      if (c !== undefined) conditional[id] = c;
      continue;
    }
    if (s.hidden) hidden.push(id);
    if (s.showWhen !== undefined) conditional[id] = s.showWhen;
  }
  let changed = false;
  const before = section.hidden ?? [];
  if (hidden.length !== before.length || hidden.some((id, i) => id !== before[i])) {
    if (hidden.length) section.hidden = hidden;
    else delete section.hidden;
    changed = true;
  }
  const keys = Object.keys(conditional);
  const prevKeys = Object.keys(prevCond);
  const same =
    keys.length === prevKeys.length && keys.every((k) => Object.hasOwn(prevCond, k) && prevCond[k] === conditional[k]);
  if (!same) {
    if (keys.length) section.conditional = conditional;
    else delete section.conditional;
    changed = true;
  }
  return changed;
}
