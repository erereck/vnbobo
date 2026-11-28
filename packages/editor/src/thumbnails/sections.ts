/**
 * SEÇÕES na faixa de miniaturas (docs/EDITOR.md §3.3; comandos do núcleo — E01
 * `doc/commands/sections.ts`): Adicionar Seção (começa no slide selecionado, como o PowerPoint, e
 * já abre o Renomear), Renomear, Remover (os slides vão para a seção de cima) e Remover Seção e
 * Slides, Mover Seção para Cima/Baixo. A seção "atual" é a do último cabeçalho clicado ou, sem
 * ele, a do slide ativo.
 */
import type { ChapterId, SectionId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { addSection, deleteSection, moveSection } from '../doc/commands/sections.ts';
import { hudAmong } from '../doc/f6.ts';
import { findSection, placeOf, sectionKey } from '../doc/model.ts';
import { openHudDelete } from './delete.ts';
import { openThumbDialog, thumbsExt, THUMBS_EXT } from './view.ts';

export interface SectionRef {
  chapter: ChapterId;
  section: SectionId;
}

/** Lembra o cabeçalho de seção clicado por último (`null` = voltar à seção do slide ativo). */
export function setCurrentSection(env: EditorEnv, ref: SectionRef | null): void {
  const s = env.store.getState();
  const cur = thumbsExt(s.view);
  const key = ref ? sectionKey(ref.chapter, ref.section) : null;
  if ((cur.section ?? null) === key) return;
  s.setViewExt(THUMBS_EXT, { ...cur, section: key });
}

/** A seção sobre a qual o menu Seção ▾ age. */
export function currentSection(env: EditorEnv): SectionRef | null {
  const s = env.store.getState();
  const doc = s.doc;
  if (!doc) return null;
  const key = thumbsExt(s.view).section;
  if (key) {
    const [chapter, section] = key.split('/') as [ChapterId, SectionId];
    if (findSection(doc.project, chapter, section)) return { chapter, section };
  }
  const p = s.selection.slide ? placeOf(doc.project, s.selection.slide) : null;
  return p ? { chapter: p.chapter, section: p.section } : null;
}

/** Seções do capítulo da seção (para mover/remover). */
function sectionsOf(env: EditorEnv, ref: SectionRef) {
  return env.store.getState().doc?.project.chapters.find((c) => c.id === ref.chapter)?.sections ?? [];
}

export const sectionActions = {
  /**
   * Adicionar Seção: a seção nova começa no slide ativo (leva ele e os seguintes da seção); sem
   * slide ativo, uma seção vazia no fim do capítulo. Depois abre o Renomear Seção.
   */
  add(env: EditorEnv): boolean {
    const s = env.store.getState();
    const doc = s.doc;
    if (!doc) return false;
    const slide = s.selection.slide;
    const place = slide ? placeOf(doc.project, slide) : null;
    const chapter = place?.chapter ?? doc.project.chapters[0]?.id;
    if (!chapter) return false;
    const before = new Set(doc.project.chapters.find((c) => c.id === chapter)?.sections.map((x) => x.id) ?? []);
    const ok = slide ? s.dispatch(addSection, { before: slide }) : s.dispatch(addSection, { chapter });
    if (!ok) return false;
    const created = env.store
      .getState()
      .doc?.project.chapters.find((c) => c.id === chapter)
      ?.sections.find((x) => !before.has(x.id));
    if (created) {
      setCurrentSection(env, { chapter, section: created.id });
      openThumbDialog(env.store, { kind: 'renameSection', chapter, section: created.id });
    }
    return true;
  },
  rename(env: EditorEnv, chapter: ChapterId, section: SectionId): void {
    setCurrentSection(env, { chapter, section });
    openThumbDialog(env.store, { kind: 'renameSection', chapter, section });
  },
  canRemove(env: EditorEnv, ref: SectionRef | null): boolean {
    return !!ref && sectionsOf(env, ref).length > 1;
  },
  /**
   * Remover Seção (os slides ficam, na seção de cima) ou Remover Seção e Slides. F6: com o slide do HUD de um
   * capítulo na seção, o "e Slides" pergunta antes ("Excluir o HUD do capítulo?" — `hudConfirmed` = já perguntou).
   */
  remove(env: EditorEnv, ref: SectionRef, withSlides: boolean, opts: { hudConfirmed?: boolean } = {}): boolean {
    const s = env.store.getState();
    const doc = s.doc;
    if (!doc) return false;
    const sec = findSection(doc.project, ref.chapter, ref.section);
    if (withSlides && sec && !opts.hudConfirmed && hudAmong(doc.project, sec.slides)) {
      openHudDelete(env.store, { ids: sec.slides, section: { chapter: ref.chapter, section: ref.section } });
      return false;
    }
    const saved = s.savedDoc;
    const unsaved = withSlides && sec && saved ? sec.slides.filter((id) => placeOf(saved.project, id) === null) : [];
    const ok = s.dispatch(deleteSection, {
      chapter: ref.chapter,
      section: ref.section,
      ...(withSlides ? { slides: 'delete' as const, unsaved } : {}),
    });
    if (ok) setCurrentSection(env, null);
    return ok;
  },
  canMove(env: EditorEnv, ref: SectionRef | null, dir: -1 | 1): boolean {
    if (!ref) return false;
    const list = sectionsOf(env, ref);
    const i = list.findIndex((x) => x.id === ref.section);
    return i >= 0 && i + dir >= 0 && i + dir < list.length;
  },
  /** Mover Seção para Cima/Baixo (dentro do capítulo). */
  move(env: EditorEnv, ref: SectionRef, dir: -1 | 1): boolean {
    const list = sectionsOf(env, ref);
    const i = list.findIndex((x) => x.id === ref.section);
    if (i < 0 || i + dir < 0 || i + dir >= list.length) return false;
    // índice ANTES de tirar a movida: para baixo, depois da vizinha (i + 2)
    const index = dir < 0 ? i - 1 : i + 2;
    return env.store.getState().dispatch(moveSection, {
      chapter: ref.chapter,
      section: ref.section,
      to: { chapter: ref.chapter, index },
    });
  },
};
