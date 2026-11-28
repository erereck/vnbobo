/**
 * NOMES de slide para mostrar (docs/EDITOR.md §3.3): o número de um slide MUDA quando se insere
 * outro antes dele; o NOME (`Slide.name`, Renomear Slide) e o ID, não. Por isso a miniatura, o
 * `SlidePicker`, as frases da lista de ações ("Ir para: Parque (hub)" — E11), o Localizar e o
 * Verificar mostram o nome; sem nome, a SEÇÃO + o 1º texto do slide. Puro (sem DOM).
 *
 * Também: a posição ORIGINAL no .pptm (`origin.index`, a que a análise e as listas de bugs citam)
 * — "(era 705 no .pptm)" quando a posição atual já é outra.
 */
import type { ObjectId, SlideId, TextBody } from '@vnbobo/format';
import type { Immutable } from 'immer';
import { findSection, placeOf, type EditorDoc } from '../doc/model.ts';
import { viewSlide, walkObjects, type ReadonlyObject } from '../doc/slide-view.ts';

/**
 * Visita os objetos do slide VISTO em profundidade (pai antes dos filhos), na ordem de desenho.
 * Pelo `walkObjects` (desce pelos filhos já em mãos): pedir os filhos de cada grupo por ID montaria
 * o índice de lugares de TODO slide com grupo — no índice de texto frio do SUB era ~metade do custo.
 */
export function forEachViewedObject(
  doc: EditorDoc,
  slide: SlideId,
  fn: (o: ReadonlyObject, parent: ObjectId | null) => void,
): void {
  walkObjects(doc, slide, (o, place) => fn(o, place.parent));
}

/** Texto puro de um corpo de texto (parágrafos separados por `\n`). */
export function bodyText(body: Immutable<TextBody> | TextBody | undefined): string {
  // lido como o tipo simples (o `Immutable` profundo estoura o verificador de tipos)
  const b = body as TextBody | undefined;
  if (!b) return '';
  return b.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

/** Textos que um objeto MOSTRA (forma: o corpo; rótulo de variável: o modelo). */
export function objectText(o: ReadonlyObject): string {
  if (o.kind === 'shape') return bodyText(o.text);
  // W17 (AMIGO-06): o modelo de uma PARTE de componente (`{table("itens", at(Itens, 0), "nome")}`) é código, não texto
  if (o.kind === 'control' && o.control.type === 'label')
    return o.component?.part !== undefined && o.control.text.includes('{') ? '' : o.control.text;
  return '';
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

/** 1º texto não vazio do slide (ordem de desenho), numa linha só. `''` se não há texto. */
export function firstText(doc: EditorDoc, slide: SlideId): string {
  let found = '';
  forEachViewedObject(doc, slide, (o) => {
    if (found) return;
    const t = oneLine(objectText(o));
    if (t) found = t;
  });
  return found;
}

const namedMemo = new WeakMap<object, ReadonlySet<SlideId>>();

/** Slides com nome (legenda na miniatura) — memoizado pela referência de `doc.slides`. */
export function namedSlides(slides: EditorDoc['slides'] | null | undefined): ReadonlySet<SlideId> {
  if (!slides) return new Set();
  let set = namedMemo.get(slides);
  if (!set) {
    const out = new Set<SlideId>();
    for (const [id, s] of Object.entries(slides)) if (s.name?.trim()) out.add(id);
    namedMemo.set(slides, (set = out));
  }
  return set;
}

/** Nome dado ao slide (Renomear Slide), ou `null`. */
export function slideName(doc: EditorDoc, slide: SlideId): string | null {
  const name = viewSlide(doc, slide)?.name?.trim();
  return name ? name : null;
}

/**
 * Rótulo do slide: o NOME; sem nome, "seção · 1º texto" (ou só a seção). Para frases como
 * "Ir para: Parque (hub)" e listas de slides.
 */
export function slideLabel(doc: EditorDoc, slide: SlideId, max = 48): string {
  const name = slideName(doc, slide);
  if (name) return clip(name, max);
  const place = placeOf(doc.project, slide);
  const section = place ? (findSection(doc.project, place.chapter, place.section)?.title ?? '') : '';
  const text = viewSlide(doc, slide) ? firstText(doc, slide) : '';
  if (section && text) return clip(`${section} · ${text}`, max);
  return clip(section || text || 'Slide sem texto', max);
}

/** "Slide 12 · Parque" (número ATUAL dentro do capítulo + rótulo). */
export function slideCaption(doc: EditorDoc, slide: SlideId, max = 48): string {
  const place = placeOf(doc.project, slide);
  const label = slideLabel(doc, slide, max);
  return place ? `Slide ${place.number} · ${label}` : label;
}

/**
 * Posição ORIGINAL no .pptm quando difere da atual ("era 705 no .pptm"), ou `null` (slide criado
 * no editor, ou posição igual).
 */
export function originNote(doc: EditorDoc, slide: SlideId): string | null {
  const s = viewSlide(doc, slide);
  const place = placeOf(doc.project, slide);
  const index = s?.origin?.index;
  if (!place || index === undefined || index === place.number) return null;
  return `era ${index} no .pptm`;
}

/** Dica completa da miniatura: "Slide 12 · Parque (era 705 no .pptm)". */
export function slideTooltip(doc: EditorDoc, slide: SlideId): string {
  const place = placeOf(doc.project, slide);
  const name = slideName(doc, slide);
  const note = originNote(doc, slide);
  const hidden = viewSlide(doc, slide)?.hidden ? ' — oculto' : '';
  return `Slide ${place?.number ?? '?'}${name ? ` · ${name}` : ''}${note ? ` (${note})` : ''}${hidden}`;
}
