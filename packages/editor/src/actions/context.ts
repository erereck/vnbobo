/**
 * Contextos do catálogo de ações (dono: E11) a partir do documento: o que dá para escolher (slides,
 * objetos, variáveis, faixas, arquivos, capítulos, minigames) e os NOMES para as frases ("Ir para:
 * Parque (slide 12)" — o nome do slide vem de `Slide.name`; sem nome, seção + 1º texto: `slideLabel`
 * do E04). Puro (sem DOM).
 */
import {
  resolveSequential,
  type AssetId,
  type ChapterId,
  type ModuleId,
  type ObjectId,
  type ObjectRef,
  type SlideId,
  type TrackId,
} from '@vnbobo/format';
import { docIndex, orderedSlideIds, placeOf, type EditorDoc } from '../doc/model.ts';
import { readObject, walkObjects } from '../doc/slide-view.ts';
import { slideLabel } from '../thumbnails/names.ts';
import type { CatalogContext, PhraseContext } from './catalog.ts';
import { preferredVariable, type VariableHistory } from './default-variable.ts';

/** Objeto de qualquer slide carregado: onde está e como se chama. */
export interface ObjectInfo {
  slide: SlideId;
  name: string;
  kind: string;
}

const objectIndexMemo = new WeakMap<object, ReadonlyMap<ObjectId, ObjectInfo>>();

/** Índice ID → objeto de TODOS os slides carregados (memoizado pela referência de `doc.slides`). */
export function objectIndex(doc: EditorDoc): ReadonlyMap<ObjectId, ObjectInfo> {
  let m = objectIndexMemo.get(doc.slides);
  if (!m) {
    const out = new Map<ObjectId, ObjectInfo>();
    for (const id of Object.keys(doc.slides)) {
      walkObjects(doc, id, (o) => void out.set(o.id, { slide: id, name: o.name, kind: o.kind }));
    }
    objectIndexMemo.set(doc.slides, (m = out));
  }
  return m;
}

/** "Parque (slide 12)" — o nome (ou seção + 1º texto) e o número ATUAL no capítulo. */
export function slidePhrase(doc: EditorDoc, slide: SlideId): string {
  const place = placeOf(doc.project, slide);
  if (!place) return `slide inexistente (${slide})`;
  return `${slideLabel(doc, slide, 40)} (slide ${place.number})`;
}

/** Nome de um alvo de objeto ("Kid", "Kid (no slide 7)", "Ana em todos os slides"). */
export function objectPhrase(doc: EditorDoc, ref: ObjectRef, current: SlideId | null): string {
  if (typeof ref !== 'string') {
    const name = ref.identity.includes(':') ? ref.identity.slice(ref.identity.indexOf(':') + 1) : ref.identity;
    return `"${name}" em todos os slides`;
  }
  // o caso comum (objeto do próprio slide) sem montar o índice do projeto inteiro
  const local = current && doc.slides[current] ? readObject(doc, current, ref) : null;
  if (local) return `"${local.name}"`;
  const info = objectIndex(doc).get(ref);
  if (!info) return `objeto inexistente (${ref})`;
  if (info.slide === current) return `"${info.name}"`;
  const place = placeOf(doc.project, info.slide);
  return `"${info.name}" (no slide ${place?.number ?? '?'})`;
}

/** Nomes para as frases do catálogo, a partir do slide atual. */
export function phraseContext(doc: EditorDoc, current: SlideId | null): PhraseContext {
  return {
    slide: (id) => slidePhrase(doc, id),
    object: (ref) => objectPhrase(doc, ref, current),
    asset: (id) => doc.project.assets[id]?.originalName ?? `arquivo ${id}`,
    track: (id) => {
      const t = doc.project.tracks.find((x) => x.id === id);
      return t ? `"${t.title ?? t.id}"` : `faixa inexistente (${id})`;
    },
    chapter: (id) => {
      const c = doc.project.chapters.find((x) => x.id === id);
      return c ? `"${c.title}"` : `capítulo inexistente (${id})`;
    },
    module: (id) => {
      const m = doc.project.modules?.find((x) => x.id === id);
      return m ? `"${m.title ?? m.id}"` : `"${id}"`;
    },
  };
}

/**
 * O que o editor oferece para uma ação nova no slide `slide`. `history` (L11): a variável padrão é a mais recente nela
 * (`actions/default-variable.ts`).
 */
export function catalogContext(
  doc: EditorDoc,
  slide: SlideId | null,
  history?: VariableHistory | null,
): CatalogContext {
  const objects: ObjectId[] = [];
  const mediaObjects: ObjectId[] = [];
  if (slide && doc.slides[slide]) {
    walkObjects(doc, slide, (o) => {
      objects.push(o.id);
      if (o.kind === 'media') mediaObjects.push(o.id);
    });
  }
  const index = docIndex(doc.project);
  const next = slide ? resolveSequential(index, slide, 'next') : null;
  const all = orderedSlideIds(doc.project);
  const image: AssetId[] = [];
  const audio: AssetId[] = [];
  for (const [id, a] of Object.entries(doc.project.assets)) {
    if (a.kind === 'image') image.push(id);
    else if (a.kind === 'audio') audio.push(id);
  }
  return {
    slide,
    defaultSlide: next ?? slide ?? all[0] ?? null,
    objects,
    mediaObjects,
    variables: doc.project.variables,
    tracks: doc.project.tracks.map((t): TrackId => t.id),
    assets: { image, audio },
    chapters: doc.project.chapters.map((c): ChapterId => c.id),
    modules: (doc.project.modules ?? []).map((m): ModuleId => m.id),
    prefer: (type) => preferredVariable(doc, [type], history)?.name,
  };
}
