/**
 * "O clique leva ao slide/objeto" (PLANO_F4 E13): achado do Verificar (ou do Publicar) → slide ativo
 * no modo Normal, com o objeto selecionado no palco quando ele ainda existe nesse slide (filho de
 * grupo inclusive). Slide que não existe mais = `false` (o painel diz).
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import { readObject } from '../doc/slide-view.ts';
import { slideCaption } from '../thumbnails/names.ts';

export function goToFinding(env: Pick<EditorEnv, 'store'>, slide: SlideId, object?: ObjectId): boolean {
  const st = env.store.getState();
  const doc = st.doc;
  if (!doc || !placeOf(doc.project, slide)) return false;
  const objects = object && doc.slides[slide] && readObject(doc, slide, object) ? [object] : [];
  st.select({ slide, slides: [slide], objects });
  st.setView({ mode: 'normal', focus: objects.length ? 'canvas' : 'slides' });
  return true;
}

/** "Episódio 3 · Slide 12 · Parque" (o capítulo só com mais de um), ou "Slide que não existe mais". */
export function placeText(doc: EditorDoc, slide: SlideId): string {
  const place = placeOf(doc.project, slide);
  if (!place) return `Slide que não existe mais (${slide})`;
  const chapter = doc.project.chapters.find((c) => c.id === place.chapter);
  const caption = slideCaption(doc, slide, 40);
  return doc.project.chapters.length > 1 && chapter ? `${chapter.title} · ${caption}` : caption;
}
