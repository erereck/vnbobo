/**
 * Regras normativas PURAS que mais de um pacote precisa aplicar igual (runtime, render,
 * verificador, editor). Cada uma implementa um parágrafo de docs/FORMATO.md — mudou a
 * regra? Mude aqui, no teste e no documento.
 */
import { TRANSITION_DEFAULT_MS, TRANSITION_SPEED_MS } from './constants.ts';
import type { Ms, ObjectId } from './types/common.ts';
import type { WorldOverride, WorldState } from './types/save.ts';
import type { SlideKind, Transition } from './types/slide.ts';
import type { Paragraph } from './types/text.ts';

// ---------------------------------------------------------------------------
// Transições (FORMATO §5, `Transition`)
// ---------------------------------------------------------------------------

export interface TransitionTables {
  speed: Readonly<Record<'fast' | 'med' | 'slow', number>>;
  type: Readonly<Partial<Record<string, number>>>;
}

/**
 * Duração efetiva de uma transição em ms: `explicit` usa `ms`; `speed` usa a tabela de
 * `spd` (ausente = `fast`); `typeDefault` usa a tabela por tipo e, sem entrada nela, a de
 * `spd` — sem `p14:dur` o PowerPoint usa o `spd` em QUALQUER tipo (decisão do fim da onda 1,
 * Pedido 9 do T04; evidência em `TRANSITION_SPEED_MS`). O `ms` gravado pelo import só vale
 * para `explicit` (projetos importados antes da decisão têm `ms` = 2.000 nas Morph sem
 * `p14:dur` e tocam pelo `spd` sem reimportar). As tabelas são injetáveis para calibração/testes.
 */
export function transitionDurationMs(
  t: Transition,
  tables: TransitionTables = { speed: TRANSITION_SPEED_MS, type: TRANSITION_DEFAULT_MS },
): Ms {
  switch (t.msSource ?? 'explicit') {
    case 'explicit':
      return t.ms;
    case 'speed':
      return tables.speed[t.speed ?? 'fast'] ?? t.ms;
    case 'typeDefault':
      return tables.type[t.type] ?? tables.speed[t.speed ?? 'fast'] ?? t.ms;
  }
}

// ---------------------------------------------------------------------------
// Estado do mundo (FORMATO §6 "Visibilidade", §8 "Alvos de mundo")
// ---------------------------------------------------------------------------

/** O que as regras de mundo e de Morph leem de um objeto. */
export interface WorldKeyed {
  id: ObjectId;
  identity?: string | undefined;
  /** Linhagem de uma cópia desvinculada (F5, `ObjectBase.aliases`), do mais próximo para a raiz. */
  aliases?: readonly ObjectId[] | undefined;
}

/**
 * Identidade EFETIVA de um objeto (Morph regra 1, FORMATO §7.4): a `identity`; sem ela, a RAIZ da
 * linhagem (`aliases`, F5: a cópia desvinculada é "o mesmo objeto" que o original); sem nada, o
 * próprio ID. Duas cópias do mesmo original (ou cópia × original) têm a mesma identidade efetiva.
 * As identidades do importador (`<capítulo>:<nome>`) ficam como estão: nada muda nos importados.
 */
export function effectiveIdentity(o: WorldKeyed): string {
  return o.identity ?? o.aliases?.[o.aliases.length - 1] ?? o.id;
}

/**
 * Sobrescrita EFETIVA do mundo para um objeto, campo a campo, nesta precedência:
 * `world.objects[id]` > `world.objects[alias]` para cada alias, do mais PRÓXIMO para a raiz (F5: a
 * cópia congelada de um objeto desvinculado segue o estado que as ações por ID gravaram no original
 * — e no original do original) > `world.identities[identity]` > nenhuma. Usada pelo runtime (ações,
 * `visible()`/`textOf()`), pelo render (montagem com o mundo) e pelo editor — antes havia uma cópia
 * no render (que não pode depender do runtime). Sem `aliases`, é a regra de antes da F5.
 */
export function effectiveOverride(
  world: WorldState,
  id: ObjectId,
  identity?: string,
  aliases?: readonly ObjectId[],
): WorldOverride | undefined {
  const byIdentity = identity !== undefined ? world.identities[identity] : undefined;
  const byId = world.objects[id];
  let lineage: WorldOverride | undefined;
  if (aliases)
    for (let i = aliases.length - 1; i >= 0; i--) {
      const a = world.objects[aliases[i] as ObjectId];
      if (a) lineage = lineage ? { ...lineage, ...a } : a;
    }
  if (!byIdentity && !lineage) return byId;
  if (!byIdentity && !byId) return lineage;
  if (!lineage && !byId) return byIdentity;
  return { ...byIdentity, ...lineage, ...byId };
}

/** `effectiveOverride` lendo `id`, `identity` e `aliases` do próprio objeto. */
export function effectiveOverrideOf(world: WorldState, o: WorldKeyed): WorldOverride | undefined {
  return effectiveOverride(world, o.id, o.identity, o.aliases);
}

/**
 * O objeto `o` responde por `ref` (uma referência de ação/expressão por ID)? Pelo próprio ID ou por
 * um ID da linhagem (F5: a ação `hide <ID do original>` vale para a cópia desvinculada).
 */
export function answersToId(o: WorldKeyed, ref: ObjectId): boolean {
  return o.id === ref || (o.aliases?.includes(ref) ?? false);
}

// ---------------------------------------------------------------------------
// Partes de texto para `iterate` (FORMATO §7, `Iterate`)
// ---------------------------------------------------------------------------

/** Uma parte de texto: parágrafo e intervalo [start, end) no texto concatenado dos trechos (UTF-16). */
export interface TextUnit {
  paragraph: number;
  start: number;
  end: number;
}

const WHITESPACE = /^\s/u;

/**
 * UM `Intl.Segmenter` por processo/página, criado na 1ª chamada (`null` = o ambiente não tem; vale o
 * code point). Criar um a cada parágrafo era 41 % do tempo de resolver um slide de fala no Edge (W9,
 * pedido 4 da P01: mediana 0,3 → 0,2 ms por slide com CPU 1×). O segmentador não guarda estado entre
 * chamadas de `segment`: reaproveitar dá o MESMO resultado.
 */
let segmenter: Intl.Segmenter | null | undefined;

function graphemes(text: string): string[] {
  if (segmenter === undefined) {
    const Seg = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
    segmenter = Seg ? new Seg(undefined, { granularity: 'grapheme' }) : null;
  }
  if (!segmenter) return Array.from(text);
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

/**
 * Letras (grafemas que não são espaço em branco) ou palavras (sequências máximas de
 * não-espaços), na ordem do texto, atravessando trechos e parágrafos. `\n` e `\t` não contam.
 * O render divide o DOM e o runtime calcula os tempos com ESTA função.
 *
 * Decisão (fim da onda 1, Pedido 7 do T04): a LETRA é o GRAFEMA. O PowerPoint conta CODE POINTS
 * não-brancos (o seletor de variação U+FE0F de um emoji "ocupa" um intervalo invisível); nos 6
 * jogos isso só muda 2 typewriters (salve.s456/11: 21 grafemas × 33 code points; ep2.s1714/25:
 * 37 × 38), que aqui terminam até 300 ms antes — o efeito seguinte, com o atraso que o PowerPoint
 * gravou, só espera mais (nada se sobrepõe nem é cortado). Dividir o DOM por code point quebraria
 * o desenho do emoji, e o grafema é a unidade certa para o texto escrito no editor (migração só de
 * ida). Desvio aceito e registrado (FORMATO §7.3; `KNOWN_LETTER_DIVERGENCES` no teste do T04).
 */
export function iterationUnits(paragraphs: readonly Paragraph[], type: 'letter' | 'word'): TextUnit[] {
  const out: TextUnit[] = [];
  paragraphs.forEach((p, paragraph) => {
    const text = p.runs.map((r) => r.text).join('');
    let pos = 0;
    let wordStart = -1;
    for (const g of graphemes(text)) {
      const space = WHITESPACE.test(g);
      if (type === 'letter') {
        if (!space) out.push({ paragraph, start: pos, end: pos + g.length });
      } else if (space) {
        if (wordStart >= 0) out.push({ paragraph, start: wordStart, end: pos });
        wordStart = -1;
      } else if (wordStart < 0) wordStart = pos;
      pos += g.length;
    }
    if (type === 'word' && wordStart >= 0) out.push({ paragraph, start: wordStart, end: pos });
  });
  return out;
}

/** Número de partes de um `iterate` (`element` = 1). */
export function countIterationUnits(paragraphs: readonly Paragraph[], type: 'letter' | 'word' | 'element'): number {
  return type === 'element' ? 1 : iterationUnits(paragraphs, type).length;
}

// ---------------------------------------------------------------------------
// Autosave (FORMATO §10)
// ---------------------------------------------------------------------------

/** Como se chegou ao slide (para o autosave e o histórico). */
export type EntryVia =
  | 'start'
  | 'goto'
  | 'next'
  | 'prev'
  | 'first'
  | 'last'
  | 'lastViewed'
  | 'call'
  | 'return'
  | 'random'
  | 'auto'
  | 'tap'
  | 'gameOver'
  | 'retry'
  | 'load'
  | 'startChapter'
  | 'newGame'
  | 'endShow';

/**
 * A entrada num slide recebe autosave? Não: slides `system`/`minigame`, capítulos
 * `launcher`, e entradas via `gameOver`/`retry`/`load` (nem a sobreposição de pausa, que não
 * é entrada de slide). Assim "Continuar"/`load latest`/`retry` nunca caem num game over.
 */
export function isAutosaveEligible(entry: {
  slideKind?: SlideKind | undefined;
  chapterKind?: 'story' | 'launcher' | undefined;
  via: EntryVia;
}): boolean {
  if (entry.slideKind === 'system' || entry.slideKind === 'minigame') return false;
  if (entry.chapterKind === 'launcher') return false;
  return entry.via !== 'gameOver' && entry.via !== 'retry' && entry.via !== 'load';
}

/**
 * Depois da F8 (PE40): o capítulo grava? `Chapter.saveable` quando escrito; senão um `launcher` num projeto com
 * `Project.titleSlide` NÃO grava (as telas de menu de um jogo com título desenhado) e todo o resto grava (como antes da
 * regra — nenhum importado tem `titleSlide`).
 */
export function isChapterSaveable(
  project: { readonly titleSlide?: string | undefined },
  chapter: { readonly kind?: 'story' | 'launcher' | undefined; readonly saveable?: boolean | undefined } | undefined,
): boolean {
  if (!chapter) return true;
  if (chapter.saveable !== undefined) return chapter.saveable;
  return !(chapter.kind === 'launcher' && project.titleSlide !== undefined);
}

/**
 * Depois da F8 (PE40): um LUGAR (o slide e o capítulo de um save, ou do jogo agora) é lugar de save? Não no
 * `Project.titleSlide` (PE36) nem num capítulo que não grava (`isChapterSaveable`). Capítulo do lugar: `chapterId`;
 * ausente (save antigo sem ele) = o capítulo que contém o slide nas seções; não achado = grava. A MESMA regra para
 * gravar (runtime) e para o Continuar ignorar um save antigo (`load latest`, `hasSave()`, a lista e o título do player).
 */
export function isSaveablePlace(
  project: {
    readonly titleSlide?: string | undefined;
    readonly chapters: readonly {
      readonly id: string;
      readonly kind?: 'story' | 'launcher' | undefined;
      readonly saveable?: boolean | undefined;
      readonly sections: readonly { readonly slides: readonly string[] }[];
    }[];
  },
  place: { readonly slideId: string; readonly chapterId?: string | undefined },
): boolean {
  if (project.titleSlide !== undefined && place.slideId === project.titleSlide) return false;
  const chapter =
    place.chapterId !== undefined
      ? project.chapters.find((c) => c.id === place.chapterId)
      : project.chapters.find((c) => c.sections.some((s) => s.slides.includes(place.slideId)));
  return isChapterSaveable(project, chapter);
}

// ---------------------------------------------------------------------------
// Pedaços de seção publicados (FORMATO §12, `BuildManifest.chunkSlides`)
// ---------------------------------------------------------------------------

/**
 * Índice do pedaço publicado (`BuildManifest.sections["<cap>/<seção>"][i]`) que contém o
 * slide: posição em `Section.slides` dividida por `chunkSlides`. -1 se não estiver na seção.
 */
export function sectionChunkIndex(section: { slides: readonly string[] }, slide: string, chunkSlides: number): number {
  const pos = section.slides.indexOf(slide);
  return pos < 0 ? -1 : Math.floor(pos / Math.max(1, chunkSlides));
}
