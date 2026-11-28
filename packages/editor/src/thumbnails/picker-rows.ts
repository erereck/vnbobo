/**
 * Linhas do SELETOR DE SLIDE (`SlidePicker.tsx` — docs/EDITOR.md §3.3, §11.1). Puro (sem DOM):
 * destinos RELATIVOS no topo ("Primeiro slide", "Próximo slide"…, como o "Colocar neste
 * Documento" do PowerPoint), depois capítulos/seções/slides; com uma busca, os slides que batem
 * pelo NÚMERO ("12", "ep2 705" = número atual, "ep2 #705" = posição no .pptm) e pelo TEXTO (índice
 * do Localizar: texto das formas, rótulos, nomes de objeto e de slide, anotações).
 */
import type { ChapterId, SlideId } from '@vnbobo/format';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import { chapterOfSlide, numberHits, parseNumberQuery, slidesMatching } from './text-index.ts';

/** Destinos relativos (os do "Colocar neste Documento" + o "Último slide exibido" da Ação). */
export type RelativeKind = 'first' | 'last' | 'next' | 'prev' | 'lastViewed';

export type PickTarget = { kind: 'slide'; slide: SlideId } | { kind: RelativeKind };

export const RELATIVE_LABELS: Readonly<Record<RelativeKind, string>> = {
  first: 'Primeiro slide',
  last: 'Último slide',
  next: 'Próximo slide',
  prev: 'Slide anterior',
  lastViewed: 'Último slide exibido',
};

export type PickerRow =
  | { kind: 'relative'; key: string; rel: RelativeKind; height: number }
  | { kind: 'header'; key: string; text: string; height: number }
  | { kind: 'slide'; key: string; slide: SlideId; number: number; chapter: ChapterId; note?: string; height: number };

export const PICKER_ROW_HEIGHT = { relative: 30, header: 24, slide: 58 } as const;

/** Resultados de busca por texto mostrados (a contagem é sempre a total). */
export const PICKER_MAX_RESULTS = 400;

export interface PickerRowsOptions {
  relative?: readonly RelativeKind[];
  /** Só um capítulo. */
  chapter?: ChapterId;
  /** Slide ativo (o capítulo dele vale para "12" sem capítulo). */
  current?: SlideId | null;
}

/**
 * Linhas da lista: relativos, depois capítulos/seções/slides — ou o resultado da busca (`found` =
 * slides encontrados; `null` sem busca).
 */
export function pickerRows(
  doc: EditorDoc,
  query: string,
  opts: PickerRowsOptions = {},
): { rows: PickerRow[]; found: number | null } {
  const rows: PickerRow[] = [];
  const q = query.trim();
  const chapters = doc.project.chapters.filter((c) => !opts.chapter || c.id === opts.chapter);
  const multi = chapters.length > 1;
  const H = PICKER_ROW_HEIGHT;
  const slideRow = (slide: SlideId, chapter: ChapterId, number: number, note?: string): PickerRow => ({
    kind: 'slide',
    key: `s:${slide}`,
    slide,
    number,
    chapter,
    ...(note ? { note } : {}),
    height: H.slide,
  });
  if (!q) {
    for (const rel of opts.relative ?? []) rows.push({ kind: 'relative', key: `r:${rel}`, rel, height: H.relative });
    for (const c of chapters) {
      if (multi) rows.push({ kind: 'header', key: `c:${c.id}`, text: c.title, height: H.header });
      let n = 0;
      for (const s of c.sections) {
        if (c.sections.length > 1)
          rows.push({ kind: 'header', key: `h:${c.id}/${s.id}`, text: s.title, height: H.header });
        for (const id of s.slides) rows.push(slideRow(id, c.id, ++n));
      }
    }
    return { rows, found: null };
  }
  const inScope = (id: SlideId): boolean => !opts.chapter || placeOf(doc.project, id)?.chapter === opts.chapter;
  const seen = new Set<SlideId>();
  const nq = parseNumberQuery(doc.project, q);
  if (nq) {
    const hits = numberHits(doc, nq, chapterOfSlide(doc, opts.current ?? null)).filter((h) => inScope(h.slide));
    if (hits.length) rows.push({ kind: 'header', key: 'h:num', text: 'Número', height: H.header });
    for (const h of hits) {
      seen.add(h.slide);
      const note =
        h.originalIndex !== undefined && h.originalIndex !== h.number ? `era ${h.originalIndex} no .pptm` : undefined;
      rows.push(slideRow(h.slide, h.chapter, h.number, note));
    }
  }
  // sem acento e sem caixa ("acao" acha "Ação"): procurar slide não troca nada
  const matches = slidesMatching(doc, q, { ignoreAccents: true }).filter((id) => inScope(id) && !seen.has(id));
  if (matches.length) rows.push({ kind: 'header', key: 'h:text', text: `Texto (${matches.length})`, height: H.header });
  for (const id of matches.slice(0, PICKER_MAX_RESULTS)) {
    const p = placeOf(doc.project, id);
    if (p) rows.push(slideRow(id, p.chapter, p.number));
  }
  return { rows, found: seen.size + matches.length };
}
