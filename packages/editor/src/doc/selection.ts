/**
 * Seleção do editor (docs/EDITOR.md §4.3). Fica FORA do documento (não é desfeita como dado),
 * mas cada entrada da história guarda a seleção antes/depois para o Ctrl+Z devolvê-la, como
 * no PowerPoint.
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import { orderedSlideIds, placeOf, type EditorDoc } from './model.ts';
import { readObject, viewSlide } from './slide-view.ts';

export interface Selection {
  /** Slide ativo (o do palco). */
  readonly slide: SlideId | null;
  /** Slides selecionados na faixa de miniaturas (contém o ativo quando há seleção). */
  readonly slides: readonly SlideId[];
  /** Objetos selecionados no slide ativo (ordem de clique; o 1º é a "âncora" do alinhar). */
  readonly objects: readonly ObjectId[];
}

export const EMPTY_SELECTION: Selection = Object.freeze({ slide: null, slides: [], objects: [] });

export function selectSlide(slide: SlideId | null): Selection {
  return { slide, slides: slide ? [slide] : [], objects: [] };
}

export function sameSelection(a: Selection, b: Selection): boolean {
  return (
    a.slide === b.slide &&
    a.slides.length === b.slides.length &&
    a.slides.every((s, i) => s === b.slides[i]) &&
    a.objects.length === b.objects.length &&
    a.objects.every((o, i) => o === b.objects[i])
  );
}

/**
 * Ajusta a seleção ao documento: tira slides/objetos que não existem mais; se o slide ativo
 * sumiu, ativa o vizinho (o que ficou no lugar dele, como o PowerPoint ao excluir).
 * `previous` = documento ANTES da mudança (para achar o vizinho); opcional.
 */
export function normalizeSelection(doc: EditorDoc, sel: Selection, previous?: EditorDoc): Selection {
  const exists = (id: SlideId): boolean => placeOf(doc.project, id) !== null;
  let slide = sel.slide && exists(sel.slide) ? sel.slide : null;
  if (!slide && sel.slide) slide = neighborOf(doc, sel.slide, previous);
  if (!slide) slide = orderedSlideIds(doc.project)[0] ?? null;
  const slides = sel.slides.filter(exists);
  if (slide && !slides.includes(slide)) slides.unshift(slide);
  // objetos do slide VISTO (F5: inclui os herdados da base — docs/EDITOR.md §4.6), pelo índice
  // memoizado do slide (O(1) por objeto, sem varrer a árvore)
  const objects =
    slide && slide === sel.slide && viewSlide(doc, slide)
      ? sel.objects.filter((o) => readObject(doc, slide, o) !== null)
      : [];
  const next: Selection = { slide, slides, objects };
  return sameSelection(next, sel) ? sel : next;
}

/** Slide que ocupa o lugar de `gone` (o seguinte; no fim, o anterior) no capítulo dele. */
function neighborOf(doc: EditorDoc, gone: SlideId, previous?: EditorDoc): SlideId | null {
  if (!previous) return null;
  const place = placeOf(previous.project, gone);
  if (!place) return null;
  const before = previous.project.chapters[place.ci]?.sections.flatMap((s) => s.slides) ?? [];
  const pos = before.indexOf(gone);
  for (let i = pos + 1; i < before.length; i++) {
    const id = before[i] as SlideId;
    if (placeOf(doc.project, id)) return id;
  }
  for (let i = pos - 1; i >= 0; i--) {
    const id = before[i] as SlideId;
    if (placeOf(doc.project, id)) return id;
  }
  return null;
}
