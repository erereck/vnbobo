/**
 * Estado de VISÃO da prévia (E12; docs/EDITOR.md §9 e §4.8): `view.preview` (o modo — com ele os
 * atalhos só valem no escopo `preview`) e `view.ext.preview` (como começar, onde o jogo está, a
 * moldura de celular, a janela "Jogar no Celular"). Nada disto entra no documento nem na história.
 *
 * - **F5 = Do Começo do CAPÍTULO** do slide selecionado (com o estado de início de capítulo — como o
 *   PowerPoint começa ESTE arquivo); **Shift+F5 = Do Slide Atual**; **Do Começo do Jogo** = a tela de
 *   título e Novo Jogo, como o jogador (PLANO_F4, pergunta 4: padrão).
 * - **Esc** fecha e volta ao editor NO slide em que a prévia parou (`at`).
 */
import type { ChapterId, Project, SlideId } from '@vnbobo/format';
import { placeOf } from '../doc/model.ts';
import type { EditorStore, PreviewMode, ViewState } from '../doc/store.ts';

export const PREVIEW_EXT = 'preview';

/** Como a prévia começa. */
export type PreviewStart =
  /** Tela de título → Novo Jogo (ou Capítulos), como o jogador. */
  | { kind: 'title' }
  /** Início do capítulo, com o estado de início de capítulo (F5). */
  | { kind: 'chapter'; chapter: ChapterId }
  /** Direto num slide (Shift+F5). */
  | { kind: 'slide'; slide: SlideId };

export interface PreviewExt {
  /** Como a prévia aberta começou (`null` = nenhuma aberta ainda). */
  readonly start: PreviewStart | null;
  /** Slide selecionado ao abrir. */
  readonly from: SlideId | null;
  /** Slide em que o jogo está agora (Esc volta nele). */
  readonly at: SlideId | null;
  /** "Ver como celular (paisagem)": o player numa moldura de 800 × 360 px. */
  readonly phoneFrame: boolean;
  /** Janela "Jogar no Celular" (QR) aberta. */
  readonly phone: boolean;
  /** Cresce a cada abertura (a janela monta um jogo NOVO). */
  readonly run: number;
}

export const NO_PREVIEW: PreviewExt = { start: null, from: null, at: null, phoneFrame: false, phone: false, run: 0 };

/** Tamanho (px CSS) da moldura "Ver como celular": um Android comum em paisagem (DECISOES #1). */
export const PHONE_FRAME = { w: 800, h: 360 } as const;

/** Leitura tipada (referência estável para seletores). */
export function previewExt(view: Pick<ViewState, 'ext'>): PreviewExt {
  return (view.ext[PREVIEW_EXT] as PreviewExt | undefined) ?? NO_PREVIEW;
}

export function patchPreviewExt(store: EditorStore, patch: Partial<PreviewExt>): void {
  const s = store.getState();
  const cur = previewExt(s.view);
  if ((Object.keys(patch) as (keyof PreviewExt)[]).every((k) => cur[k] === patch[k])) return;
  s.setViewExt(PREVIEW_EXT, { ...cur, ...patch });
}

/**
 * Como começar no modo pedido, a partir do slide selecionado: F5 = o capítulo dele (sem seleção, o
 * do início do jogo); Shift+F5 = ele (sem seleção, igual ao F5).
 */
export function previewStartFor(project: Project, mode: PreviewMode, selected: SlideId | null): PreviewStart {
  if (mode === 'game') return { kind: 'title' };
  const place = selected ? placeOf(project, selected) : null;
  if (mode === 'current' && selected && place) return { kind: 'slide', slide: selected };
  const chapter =
    place?.chapter ?? placeOf(project, project.start)?.chapter ?? project.chapters[0]?.id ?? ('' as ChapterId);
  return { kind: 'chapter', chapter };
}

/**
 * Abre a prévia (descarrega antes o texto digitado e ainda não despachado — a prévia lê o
 * documento em memória, nada é gravado). `false` = sem projeto aberto.
 */
export function openPreview(store: EditorStore, mode: PreviewMode, opts: { phoneFrame?: boolean } = {}): boolean {
  const s = store.getState();
  if (!s.doc) return false;
  s.flushPending();
  const doc = store.getState().doc;
  if (!doc) return false;
  const selected = store.getState().selection.slide;
  const cur = previewExt(store.getState().view);
  store.getState().setViewExt(PREVIEW_EXT, {
    ...cur,
    start: previewStartFor(doc.project, mode, selected),
    from: selected,
    at: null,
    phoneFrame: opts.phoneFrame ?? false,
    run: cur.run + 1,
  } satisfies PreviewExt);
  store.getState().setView({ preview: mode });
  return true;
}

/**
 * Fecha a prévia e volta ao editor no slide em que o jogo parou (`at`; se o jogo não chegou a
 * nenhum slide — tela de título, erro —, no que estava selecionado).
 */
export function closePreview(store: EditorStore): void {
  const s = store.getState();
  if (s.view.preview === null) return;
  const ext = previewExt(s.view);
  s.setView({ preview: null });
  const doc = store.getState().doc;
  const target = ext.at && doc && placeOf(doc.project, ext.at) ? ext.at : null;
  if (target && target !== store.getState().selection.slide)
    store.getState().select({ slide: target, slides: [target], objects: [] });
}
