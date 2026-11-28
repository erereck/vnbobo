/**
 * Estado da ÁREA DE TRANSFERÊNCIA e do PINCEL (dono: E06), fora do documento e fora da história:
 *
 * - o pacote copiado EM MEMÓRIA por janela (`WeakMap` pelo store — sobrevive a abrir outro projeto
 *   na mesma janela, como copiar de uma apresentação e colar em outra), com a FONTE de origem (para
 *   ler os bytes dos assets ao colar noutro projeto), os bytes dos assets ainda NÃO gravados na
 *   origem (`PendingAssets` — somem ao gravar ou trocar de projeto) e quantas vezes já foi colado
 *   em cada slide (colar de novo no mesmo slide desloca, como o PowerPoint);
 * - a formatação copiada (Ctrl+Shift+C) e o modo Pincel (`view.ext.clipboard`: o botão ligado,
 *   "fixo" com dois cliques);
 * - os SEMELHANTES selecionados em todos os slides (`view.ext.similar` — Página Inicial ›
 *   Selecionar ▾; o Pincel e o Formatar aplicam em todos).
 */
import type { AssetId, ObjectId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { ClipPackage, CutRelink, CutRestore, PaintFormat } from '../doc/commands/arrange.ts';
import type { SimilarHit, SimilarRef } from '../doc/similar.ts';
import { readObject } from '../doc/slide-view.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import type { ProjectSource } from '../io/source.ts';

export interface ClipMemory {
  pkg: ClipPackage;
  /** Fonte CONCRETA do projeto de origem (não a trocável da janela). */
  source: ProjectSource | null;
  /** Bytes de assets da origem que ainda não estavam gravados. */
  blobs: Map<AssetId, Blob>;
  /** Colagens por slide de destino (deslocamento das seguintes). */
  pastes: Map<SlideId, number>;
  /** Colagens no total (recortar objetos: só a 1ª é "mover"). */
  pasted: number;
  /**
   * Recortar SLIDES: o que o Excluir do recorte levou a outro slide (`cutRelinks`: links, início,
   * Pausa, capa) — o colar que devolve o slide com o MESMO ID devolve isto também (recortar+colar =
   * mover).
   */
  relinks?: readonly CutRelink[];
  /**
   * Recortar SLIDES da F5: os outros slides que o Excluir do recorte mudou na estrutura da F5 (`cutRestores`: a
   * promoção de uma base recortada) — o colar que devolve o slide com o MESMO ID desfaz a promoção (V08).
   */
  restores?: readonly CutRestore[];
}

const memory = new WeakMap<EditorStore, ClipMemory>();
const formats = new WeakMap<EditorStore, PaintFormat>();

export function rememberClip(
  store: EditorStore,
  clip: Omit<ClipMemory, 'pastes' | 'pasted' | 'relinks' | 'restores'>,
): void {
  memory.set(store, { ...clip, pastes: new Map(), pasted: 0 });
}

export function clipOf(store: EditorStore): ClipMemory | null {
  return memory.get(store) ?? null;
}

export function forgetClip(store: EditorStore): void {
  memory.delete(store);
}

/** Formatação copiada (Ctrl+Shift+C). */
export function copiedFormat(store: EditorStore): PaintFormat | null {
  return formats.get(store) ?? null;
}

export function setCopiedFormat(store: EditorStore, f: PaintFormat): void {
  formats.set(store, f);
}

// ---------------------------------------------------------------------------
// Estado de visão: Pincel e semelhantes
// ---------------------------------------------------------------------------

export const CLIPBOARD_EXT = 'clipboard';
export const SIMILAR_EXT = 'similar';

export interface PainterState {
  format: PaintFormat;
  /** Dois cliques no botão: continua ligado depois de pintar (até Esc ou clicar no botão). */
  sticky: boolean;
  /** De onde veio (não pinta a própria origem). */
  source: { slide: SlideId; ids: readonly ObjectId[] };
  /** Quando ligou (dois cliques seguidos = fixo). */
  at: number;
}

export interface ClipboardViewExt {
  painter: PainterState | null;
  /** Janela Colar Especial aberta. */
  pasteSpecial?: boolean;
}

const NO_CLIPBOARD_EXT: ClipboardViewExt = Object.freeze({ painter: null });

export function clipboardExt(view: Pick<ViewState, 'ext'>): ClipboardViewExt {
  return (view.ext[CLIPBOARD_EXT] as ClipboardViewExt | undefined) ?? NO_CLIPBOARD_EXT;
}

export function setPainter(env: EditorEnv, painter: PainterState | null): void {
  const s = env.store.getState();
  if (clipboardExt(s.view).painter === painter) return;
  s.setViewExt(CLIPBOARD_EXT, { ...clipboardExt(s.view), painter });
}

export function openPasteSpecial(env: EditorEnv, open: boolean): void {
  const s = env.store.getState();
  s.setViewExt(CLIPBOARD_EXT, { ...clipboardExt(s.view), pasteSpecial: open });
}

/** Semelhantes em todos os slides (o conjunto vale enquanto a seleção for dele). */
export interface SimilarSet {
  ref: SimilarRef;
  hits: readonly SimilarHit[];
  total: number;
}

export function similarSet(view: Pick<ViewState, 'ext'>): SimilarSet | null {
  return (view.ext[SIMILAR_EXT] as SimilarSet | null | undefined) ?? null;
}

export function setSimilarSet(env: EditorEnv, set: SimilarSet | null): void {
  const s = env.store.getState();
  if (similarSet(s.view) === set) return;
  s.setViewExt(SIMILAR_EXT, set);
}

/**
 * Os alvos dos SEMELHANTES em todos os slides, só com o que ainda existe (`null` = nenhum conjunto
 * ativo). Para o Pincel (E06), o Formatar (E08) e o Pincel de Animação (E10) aplicarem em todos.
 */
export function similarTargets(env: EditorEnv): { slide: SlideId; ids: ObjectId[] }[] | null {
  const s = env.store.getState();
  const set = similarSet(s.view);
  const doc = s.doc;
  if (!set || !doc) return null;
  const out: { slide: SlideId; ids: ObjectId[] }[] = [];
  for (const h of set.hits) {
    const slide = doc.slides[h.slide];
    if (!slide) continue;
    const ids = h.ids.filter((id) => readObject(doc, h.slide, id) !== null);
    if (ids.length) out.push({ slide: h.slide, ids });
  }
  return out;
}
