/**
 * Ações de INTERFACE do HUD do capítulo (dono: L08): abrir/criar o HUD e entrar no modo **Editar HUD**, sair dele
 * (**Fechar HUD**), o caso "em migração" (a janela que pede Concluir migração) e o liga/desliga do HUD num slide. Os
 * `UiCommand`s (`commands-ui/hud.commands.ts`), a dica do palco (`canvas/layers/hud.tsx`), a faixa amarela e o
 * Formatar chamam daqui — uma regra só.
 */
import type { ChapterId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { createHud, setSlidesHud, type SetSlidesHudArgs } from '../doc/commands/hud.ts';
import { placeOf } from '../doc/model.ts';
import { rawSlide, viewSlide } from '../doc/slide-view.ts';
import { step } from '../doc/transaction.ts';
import { ioView } from '../io/view.ts';
import {
  chapterOfSlide,
  editingHud,
  hudCloseTarget,
  hudEditView,
  hudHiddenOn,
  isHudSlide,
  isModuleSlide,
  setHudEditView,
} from './model.ts';

/** Janela "em migração" do HUD (estado de visão). */
export const HUD_MIGRATE_VIEW = 'hudMigrate';

export interface HudMigrateView {
  readonly chapter: ChapterId;
  readonly back: SlideId | null;
}

export function hudMigrateView(view: { ext: Readonly<Record<string, unknown>> }): HudMigrateView | null {
  return (view.ext[HUD_MIGRATE_VIEW] as HudMigrateView | null | undefined) ?? null;
}

/** O capítulo do slide ativo (o 1º do projeto se o ativo não é de nenhum). */
export function activeChapter(env: EditorEnv): ChapterId | null {
  const s = env.store.getState();
  if (!s.doc) return null;
  const editing = editingHud(s.doc, s.selection.slide);
  if (editing) return editing.id;
  return chapterOfSlide(s.doc.project, s.selection.slide)?.id ?? s.doc.project.chapters[0]?.id ?? null;
}

/** Põe o slide do HUD no palco (o modo Editar HUD), lembrando de onde a pessoa veio. */
function enterHud(env: EditorEnv, chapter: ChapterId, hud: SlideId, back: SlideId | null): void {
  const s = env.store.getState();
  setHudEditView(env.store, { chapter, back });
  s.select({ slide: hud, slides: [hud], objects: [] });
  s.setView({ focus: 'canvas' });
}

/**
 * **HUD do Capítulo (placar, vida, mochila)…**: abre o HUD do capítulo do slide ativo (cria, se faltar — num importado
 * "em migração" a janela pede Concluir migração antes). `false` = nada feito (recusa na barra).
 */
export function openChapterHud(env: EditorEnv, opts: { chapter?: ChapterId } = {}): boolean {
  const s = env.store.getState();
  const doc = s.doc;
  if (!doc) return false;
  const chapterId = opts.chapter ?? activeChapter(env);
  const chapter = doc.project.chapters.find((c) => c.id === chapterId);
  if (!chapter) return false;
  const active = s.selection.slide;
  const back = active && active !== chapter.hud?.slide && placeOf(doc.project, active) ? active : null;
  if (chapter.hud) {
    if (!doc.slides[chapter.hud.slide]) {
      s.notify('info', 'O HUD do capítulo ainda está carregando. Tente de novo em instantes.');
      return false;
    }
    enterHud(env, chapter.id, chapter.hud.slide, back ?? hudEditView(s.view)?.back ?? null);
    return true;
  }
  const io = ioView(s);
  if (io.readOnly !== null) {
    s.notify('info', io.readOnly);
    return false;
  }
  if (io.migrating) {
    s.setViewExt(HUD_MIGRATE_VIEW, { chapter: chapter.id, back } satisfies HudMigrateView);
    return false;
  }
  if (!s.dispatch(createHud, { chapter: chapter.id })) return false;
  const hud = env.store.getState().doc?.project.chapters.find((c) => c.id === chapter.id)?.hud?.slide;
  if (!hud) return false;
  enterHud(env, chapter.id, hud, back);
  return true;
}

/** **Fechar HUD**: volta ao slide de onde a pessoa veio (ou ao início do capítulo). */
export function closeChapterHud(env: EditorEnv): void {
  const s = env.store.getState();
  const doc = s.doc;
  const chapter = editingHud(doc, s.selection.slide);
  const view = hudEditView(s.view);
  setHudEditView(env.store, null);
  if (!doc || !chapter) return;
  const target = hudCloseTarget(doc, chapter, view?.chapter === chapter.id ? view.back : null);
  if (target) s.select({ slide: target, slides: [target], objects: [] });
}

/** Os slides que o "Ocultar o HUD" atinge: a seleção da faixa (ou o ativo), sem o próprio HUD nem layouts. */
export function hudTargets(env: EditorEnv): SlideId[] {
  const s = env.store.getState();
  const doc = s.doc;
  if (!doc) return [];
  const ids = s.selection.slides.length ? s.selection.slides : s.selection.slide ? [s.selection.slide] : [];
  return ids.filter(
    (id) =>
      !id.startsWith('layout:') && !!rawSlide(doc, id) && !isHudSlide(doc.project, id) && hudHiddenOn(doc, id) !== null,
  );
}

/** O HUD está oculto em TODOS os alvos? (o "marcado" da caixa) */
export function hudHiddenOnAll(env: EditorEnv): boolean {
  const doc = env.store.getState().doc;
  const ids = hudTargets(env);
  return !!doc && ids.length > 0 && ids.every((id) => hudHiddenOn(doc, id) === true);
}

/**
 * Liga/desliga o HUD nos alvos (uma entrada): `hide` = oculto em todos (num minigame, o padrão — tira o `'show'`);
 * `false` = aparece em todos (num minigame grava `'show'`; nos outros tira o `'hide'`).
 */
export function setHudHidden(env: EditorEnv, hidden: boolean, ids: readonly SlideId[] = hudTargets(env)): boolean {
  const s = env.store.getState();
  const doc = s.doc;
  if (!doc || !ids.length) return false;
  const hide: SlideId[] = [];
  const show: SlideId[] = [];
  const clear: SlideId[] = [];
  for (const id of ids) {
    const slide = viewSlide(doc, id);
    const raw = rawSlide(doc, id);
    if (!slide || !raw) continue;
    const module = isModuleSlide(slide);
    const want: 'hide' | 'show' | null = hidden ? (module ? null : 'hide') : module ? 'show' : null;
    if ((raw.hud ?? null) === want) continue;
    (want === 'hide' ? hide : want === 'show' ? show : clear).push(id);
  }
  const args: SetSlidesHudArgs[] = [
    ...(hide.length ? [{ slides: hide, hud: 'hide' as const }] : []),
    ...(show.length ? [{ slides: show, hud: 'show' as const }] : []),
    ...(clear.length ? [{ slides: clear, hud: null }] : []),
  ];
  const [first] = args;
  if (!first) return false;
  if (args.length === 1) return s.dispatch(setSlidesHud, first);
  return s.dispatchBatch(
    hidden ? 'Ocultar o HUD do capítulo' : 'Mostrar o HUD do capítulo',
    args.map((a) => step(setSlidesHud, a)),
  );
}
