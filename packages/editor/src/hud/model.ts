/**
 * O HUD DO CAPÍTULO no editor (dono: L08 — docs/PLANO_F6.md L08; F6_DESENHO §D2.3, §D5.6) — PURO (sem DOM):
 *
 * - qual HUD aparece por cima de um slide (`hudOver`): o slide do HUD do capítulo dele (`Chapter.hud`), a MESMA regra
 *   do jogo (`hudVisibleOn` do `@vnbobo/runtime/core` — `hud: 'hide'` esconde; slide com minigame só com `hud: 'show'`)
 *   — o palco Normal e as miniaturas desenham com ela, como os objetos herdados do layout (EDITOR §0 regra 3);
 * - o modo **Editar HUD** (o slide ativo é o slide do HUD de um capítulo) e de onde a pessoa veio (`HudEditView`, no
 *   `view.ext` — nada vai para o documento): o palco mostra o slide de baixo desbotado como referência e a faixa
 *   amarela "Você está editando o HUD do capítulo…" com **Fechar HUD**;
 * - os textos da interface (pt-BR, nomes da regra 9 do PLANO_F6).
 *
 * O formato (`Chapter.hud`, `Slide.hud`) e a semântica moram no `@vnbobo/format`/`@vnbobo/runtime` — aqui só o que
 * o editor precisa para mostrar e para os comandos (`doc/commands/hud.ts`).
 */
import type { ChapterId, Project, Slide, SlideId } from '@vnbobo/format';
import { hudVisibleOn } from '@vnbobo/runtime/core';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import { layoutOfSlide, viewSlide } from '../doc/slide-view.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';

type Chapter = Project['chapters'][number];

// ---------------------------------------------------------------------------------------------
// Textos (pt-BR — os nomes da interface, PLANO_F6 §1 regra 9)
// ---------------------------------------------------------------------------------------------

/** Rótulo do comando da faixa (Jogo › Projeto). */
export const HUD_COMMAND_LABEL = 'HUD do Capítulo (placar, vida, mochila)…';
/** Título da seção oculta que guarda o slide do HUD. */
export const HUD_SECTION_TITLE = 'HUD';
/** Nome do slide do HUD (aparece na faixa e no Painel de Seleção). */
export const HUD_SLIDE_NAME = 'HUD do capítulo';
/** A faixa amarela do modo Editar HUD. */
export const HUD_EDIT_BANNER =
  'Você está editando o HUD do capítulo — ele aparece por cima de todos os slides do capítulo.';
/** O botão que sai do modo Editar HUD. */
export const HUD_CLOSE_LABEL = 'Fechar HUD';
/** A dica de um objeto do HUD clicado no palco Normal. */
export const HUD_OBJECT_HINT = 'Isto é do HUD do capítulo';
/** O botão da dica (como "Editar no Slide Mestre" dos objetos do layout). */
export const HUD_EDIT_LABEL = 'Editar no HUD do Capítulo';
/** A caixa do Formatar Plano de Fundo / menu da miniatura. */
export const HUD_HIDE_LABEL = 'Ocultar o HUD do capítulo';
/** A caixa de um slide de minigame (lá o padrão é OCULTO). */
export const HUD_SHOW_LABEL = 'Mostrar o HUD neste slide';
/** Dica de quem não tem HUD no capítulo. */
export const HUD_NONE_TIP = 'Este capítulo ainda não tem HUD: crie em Jogo › HUD do Capítulo (placar, vida, mochila)….';
/** A entrada no Slide Mestre (onde o PowerPoint põe "algo em todos os slides"). */
export const HUD_MASTER_LABEL = 'HUD do Capítulo (aparece em TODOS os slides)';
export const HUD_MASTER_TIP =
  'Os layouts só valem nos slides com layout (não nos hubs nem nos minigames). Placar, vida e mochila em TODOS os slides do capítulo: o HUD.';
/** O "Mover para o HUD" (objeto de um layout que só aparece nos slides com o layout). */
export const HUD_MOVE_LABEL = 'Mover para o HUD';
export const HUD_MOVE_HINT =
  'Isto só aparece nos slides com este layout (não nos hubs nem nos minigames). Para aparecer em TODOS os slides do capítulo, use o HUD.';
/** Slide que entrou na seção oculta do HUD (o Novo Slide com o HUD no palco insere "depois do ativo"). */
export const HUD_SECTION_SLIDE_HINT =
  'O slide novo entrou na seção do HUD (depois do HUD do capítulo), fora da história. Para criar slides da história, feche o HUD antes.';
export const HUD_TO_STORY_LABEL = 'Levar para a história';
/** Explicação de um projeto "em migração" (sem jargão — a mesma régua do Compactar falas). */
export const HUD_MIGRATING_TEXT =
  'Este projeto foi importado e ainda está "em migração": a próxima importação regravaria as seções e o HUD sumiria. Para criar o HUD do capítulo, conclua a migração antes — o importador deixa de regravar este projeto, e ele passa a ser só do editor.';

// ---------------------------------------------------------------------------------------------
// Qual HUD aparece onde
// ---------------------------------------------------------------------------------------------

/** O capítulo de um slide (`null` = slide fora do projeto ou pseudo-slide de layout). */
export function chapterOfSlide(project: Project, slide: SlideId | null | undefined): Chapter | null {
  if (!slide || layoutOfSlide(slide) !== null) return null;
  const place = placeOf(project, slide);
  return place ? (project.chapters[place.ci] ?? null) : null;
}

/** O slide do HUD de um capítulo (`null` = sem HUD). */
export function hudSlideOf(chapter: Pick<Chapter, 'hud'> | null | undefined): SlideId | null {
  return chapter?.hud?.slide ?? null;
}

/** O slide é o HUD do PRÓPRIO capítulo (o modo Editar HUD)? */
export function isHudSlide(project: Project, slide: SlideId | null | undefined): boolean {
  if (!slide) return false;
  return project.chapters.some((c) => c.hud?.slide === slide);
}

/** O que o editor desenha por cima de um slide. */
export interface HudOver {
  readonly chapter: ChapterId;
  /** O slide do HUD (o VISTO, como no jogo). */
  readonly hud: Slide;
}

/**
 * O HUD que aparece por cima do slide `id` — a regra do jogo (`hudVisibleOn`, sobre o slide VISTO, como o runtime faz
 * com o resolvido) —, ou `null`: sem HUD no capítulo, o próprio slide do HUD, HUD não carregado, `hud: 'hide'` ou
 * minigame sem `hud: 'show'`.
 */
export function hudOver(doc: EditorDoc | null | undefined, id: SlideId | null | undefined): HudOver | null {
  if (!doc || !id) return null;
  const chapter = chapterOfSlide(doc.project, id);
  const hudId = hudSlideOf(chapter);
  if (!chapter || !hudId || hudId === id) return null;
  const slide = viewSlide(doc, id);
  if (!slide || !hudVisibleOn(slide)) return null;
  const hud = viewSlide(doc, hudId);
  return hud ? { chapter: chapter.id, hud } : null;
}

/** O HUD está oculto NESTE slide pela escolha do autor ou pelo padrão do minigame? (`null` = sem HUD no capítulo) */
export function hudHiddenOn(doc: EditorDoc, id: SlideId): boolean | null {
  const chapter = chapterOfSlide(doc.project, id);
  if (!hudSlideOf(chapter)) return null;
  const slide = viewSlide(doc, id);
  return slide ? !hudVisibleOn(slide) : null;
}

/** O slide tem minigame (`module`)? — lá o HUD é OCULTO por padrão e a caixa vira "Mostrar o HUD neste slide". */
export function isModuleSlide(slide: Pick<Slide, 'module'> | null | undefined): boolean {
  return !!slide && slide.module !== undefined;
}

// ---------------------------------------------------------------------------------------------
// Modo Editar HUD (estado de VISÃO)
// ---------------------------------------------------------------------------------------------

export const HUD_EDIT_VIEW = 'hudEdit';

/** De onde a pessoa veio ao abrir o HUD (o slide de baixo da referência e o destino do Fechar HUD). */
export interface HudEditView {
  readonly chapter: ChapterId;
  readonly back: SlideId | null;
}

export function hudEditView(view: Pick<ViewState, 'ext'>): HudEditView | null {
  return (view.ext[HUD_EDIT_VIEW] as HudEditView | null | undefined) ?? null;
}

export function setHudEditView(store: EditorStore, v: HudEditView | null): void {
  store.getState().setViewExt(HUD_EDIT_VIEW, v);
}

/** O capítulo cujo HUD está no palco (o slide ativo é o HUD), ou `null`. */
export function editingHud(doc: EditorDoc | null | undefined, active: SlideId | null | undefined): Chapter | null {
  if (!doc || !active) return null;
  return doc.project.chapters.find((c) => c.hud?.slide === active) ?? null;
}

/**
 * O slide de BAIXO da referência no Editar HUD: o slide de onde a pessoa veio (se é do capítulo e o HUD aparece nele)
 * ou o 1º slide do capítulo em que o HUD aparece. `null` = nenhum (capítulo só com o HUD).
 */
export function hudReferenceSlide(doc: EditorDoc, chapter: Chapter, back: SlideId | null): SlideId | null {
  const shows = (id: SlideId): boolean => hudOver(doc, id) !== null;
  if (back && back !== chapter.hud?.slide && chapterOfSlide(doc.project, back)?.id === chapter.id && shows(back))
    return back;
  if (chapter.start !== chapter.hud?.slide && doc.slides[chapter.start] && shows(chapter.start)) return chapter.start;
  for (const s of chapter.sections)
    for (const id of s.slides) if (id !== chapter.hud?.slide && doc.slides[id] && shows(id)) return id;
  return null;
}

/** Para onde o Fechar HUD volta: o slide de onde veio (se ainda existe), senão o início do capítulo. */
export function hudCloseTarget(doc: EditorDoc, chapter: Chapter, back: SlideId | null): SlideId | null {
  if (back && back !== chapter.hud?.slide && placeOf(doc.project, back)) return back;
  if (chapter.start !== chapter.hud?.slide && placeOf(doc.project, chapter.start)) return chapter.start;
  for (const s of chapter.sections) for (const id of s.slides) if (id !== chapter.hud?.slide) return id;
  return null;
}
