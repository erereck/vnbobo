/**
 * Faixa de miniaturas VIRTUALIZADA (docs/EDITOR.md §6): com 1.071 slides no ep1 e 2.473 no SUB,
 * só as linhas visíveis (+ margem) existem no DOM. Puro: linhas, deslocamentos e janela visível.
 *
 * Linhas: cabeçalho de CAPÍTULO (cada capítulo foi um .pptm), cabeçalho de SEÇÃO (as seções do
 * PowerPoint, recolhíveis) e SLIDE (número dentro do capítulo, contando ocultos = o "slide N" do
 * PowerPoint/VBA). Slide com NOME (`Slide.name`, Renomear Slide) ganha uma legenda embaixo da
 * miniatura (`RowMetrics.caption` a mais de altura).
 */
import type { ChapterId, Project, SectionId, SlideId } from '@vnbobo/format';

export type ThumbRow =
  | { kind: 'chapter'; key: string; chapter: ChapterId; title: string; slides: number; height: number }
  | {
      kind: 'section';
      key: string;
      chapter: ChapterId;
      section: SectionId;
      title: string;
      slides: number;
      collapsed: boolean;
      height: number;
    }
  | {
      kind: 'slide';
      key: string;
      slide: SlideId;
      chapter: ChapterId;
      section: SectionId;
      /** Posição dentro da seção (0-based) — o destino do arrastar (`moveSlides`). */
      index: number;
      number: number;
      /** Tem legenda (nome do slide) embaixo da miniatura. */
      named: boolean;
      height: number;
    }
  | {
      /**
       * Linha de uma CAMADA da faixa (F5 — `ext.ts`, `StripLayerDef.useRows`): um bloco recolhido de falas
       * (V09) que fica no lugar das linhas dos slides que representa, desenhado pela camada dona.
       */
      kind: 'custom';
      key: string;
      /** Camada que a desenha (`StripLayerDef.id`). */
      layer: string;
      chapter: ChapterId;
      section: SectionId;
      /** Posição, na seção, do 1º slide representado (o destino do arrastar). */
      index: number;
      /** Slides representados (contíguos e na ordem da seção); [] = só decoração. */
      slides: readonly SlideId[];
      height: number;
      /** Dados da camada (título, contagem…). */
      data?: unknown;
    };

export type SlideRow = Extract<ThumbRow, { kind: 'slide' }>;
export type SectionRow = Extract<ThumbRow, { kind: 'section' }>;
export type CustomRow = Extract<ThumbRow, { kind: 'custom' }>;

const EMPTY: ReadonlySet<SlideId> = new Set();

/** Qualquer linha com altura (as funções de janela visível servem para outras listas também). */
export interface Sized {
  readonly height: number;
}

export interface RowMetrics {
  chapter: number;
  section: number;
  /** Altura da linha de slide (miniatura + margens). */
  slide: number;
  /** Altura extra da legenda (nome do slide) — só nos slides com nome. */
  caption: number;
}

export function rowMetrics(thumbWidth: number, stage: { w: number; h: number }): RowMetrics {
  return { chapter: 30, section: 26, slide: Math.round((thumbWidth * stage.h) / stage.w) + 14, caption: 16 };
}

/**
 * Linhas da faixa (seções em `collapsed` mostram só o cabeçalho). `named` = slides com nome
 * (legenda embaixo da miniatura).
 */
export function buildRows(
  project: Project,
  collapsed: ReadonlySet<string>,
  m: RowMetrics,
  named: ReadonlySet<SlideId> = EMPTY,
): ThumbRow[] {
  const rows: ThumbRow[] = [];
  const multiChapter = project.chapters.length > 1;
  for (const c of project.chapters) {
    const total = c.sections.reduce((n, s) => n + s.slides.length, 0);
    if (multiChapter) {
      rows.push({ kind: 'chapter', key: `c:${c.id}`, chapter: c.id, title: c.title, slides: total, height: m.chapter });
    }
    let number = 0;
    for (const s of c.sections) {
      const key = `${c.id}/${s.id}`;
      const isCollapsed = collapsed.has(key);
      const showHeader = c.sections.length > 1 || isCollapsed || !multiChapter;
      if (showHeader) {
        rows.push({
          kind: 'section',
          key: `s:${key}`,
          chapter: c.id,
          section: s.id,
          title: s.title,
          slides: s.slides.length,
          collapsed: isCollapsed,
          height: m.section,
        });
      }
      s.slides.forEach((id, index) => {
        number++;
        if (isCollapsed) return;
        const hasName = named.has(id);
        rows.push({
          kind: 'slide',
          key: id,
          slide: id,
          chapter: c.id,
          section: s.id,
          index,
          number,
          named: hasName,
          height: hasName ? m.slide + m.caption : m.slide,
        });
      });
    }
  }
  return rows;
}

/** Deslocamento (topo) de cada linha + altura total. */
export function rowOffsets(rows: readonly Sized[]): { offsets: number[]; total: number } {
  const offsets: number[] = new Array(rows.length);
  let y = 0;
  for (let i = 0; i < rows.length; i++) {
    offsets[i] = y;
    y += (rows[i] as Sized).height;
  }
  return { offsets, total: y };
}

/** Primeira linha cujo fim passa de `y` (busca binária). */
export function rowAt(offsets: readonly number[], rows: readonly Sized[], y: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const end = (offsets[mid] as number) + (rows[mid] as Sized).height;
    if (end <= y) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo);
}

/** Janela [início, fim) de linhas a montar para a rolagem atual. */
export function visibleRange(
  offsets: readonly number[],
  rows: readonly Sized[],
  scrollTop: number,
  viewport: number,
  overscan = 3,
): [number, number] {
  if (!rows.length) return [0, 0];
  const first = rowAt(offsets, rows, scrollTop);
  const last = rowAt(offsets, rows, scrollTop + Math.max(viewport, 1));
  return [Math.max(0, first - overscan), Math.min(rows.length, last + 1 + overscan)];
}

/** `scrollTop` que deixa a linha `i` visível (mínimo movimento). */
export function scrollToRow(
  offsets: readonly number[],
  rows: readonly Sized[],
  i: number,
  scrollTop: number,
  viewport: number,
): number {
  const top = offsets[i] ?? 0;
  const bottom = top + (rows[i]?.height ?? 0);
  if (top < scrollTop) return top;
  if (bottom > scrollTop + viewport) return Math.max(0, bottom - viewport);
  return scrollTop;
}

/**
 * O que a lista lembra do render anterior para decidir se ROLA até o slide ativo (`followActive`).
 */
export interface FollowMemo {
  slide: string | null;
  /** Chaves das seções recolhidas (`view.collapsed`). */
  collapsed: readonly string[];
  /** Topo e altura da linha do slide ativo (`top` null = não estava na lista) e a janela. */
  top: number | null;
  height: number;
  viewport: number;
}

export interface FollowInput {
  slide: string | null;
  collapsed: readonly string[];
  rows: readonly Sized[];
  offsets: readonly number[];
  total: number;
  /** Linha do slide ativo (−1 = não está na lista: seção recolhida). */
  active: number;
  scrollTop: number;
  viewport: number;
  /**
   * Rolagem que a lista tinha ANTES deste render (a do último evento de rolagem). Quando a faixa muda de LARGURA
   * (janela redimensionada), as linhas encolhem e o navegador já PRENDEU o `scrollTop` no total novo antes do efeito —
   * "estava visível?" tem de olhar a rolagem de antes (achado do E14: a 1600 → 1280 px o ativo sumia da faixa).
   */
  lastScrollTop?: number;
  /**
   * Cabeçalho de seção cuja seta foi clicada: a linha agora e onde ele estava NA TELA antes de
   * recolher/expandir (px do topo da janela visível).
   */
  anchor?: { row: number; screenY: number } | null;
}

const sameKeys = (a: readonly string[], b: readonly string[]): boolean =>
  a === b || (a.length === b.length && a.every((k, i) => k === b[i]));

/**
 * Para onde a lista rola depois de um render (como o PowerPoint):
 * - o slide ativo MUDOU (teclado, Localizar, Ctrl+M, abrir com `?slide=`): até ele, mexendo o mínimo;
 * - seções recolhidas/expandidas: NADA pula — o cabeçalho clicado fica parado na tela (num projeto
 *   de 2.473 slides recolher seções é o jeito de navegar; antes a faixa voltava ao slide ativo e o
 *   cabeçalho sumia); "Expandir Tudo" pelo menu (sem cabeçalho) mostra o ativo;
 * - a linha do ativo MUDOU de lugar/tamanho (Ctrl+↓, nome novo, janela): segue SÓ se ele estava
 *   visível — rolar para longe e editar outra coisa não puxa a lista de volta.
 * Lista vazia (projeto ainda abrindo): `memo` fica como estava (o ativo continua "novo").
 */
export function followActive(memo: FollowMemo | null, now: FollowInput): { scrollTop: number; memo: FollowMemo } {
  const { rows, offsets, active, scrollTop, viewport } = now;
  if (!rows.length) return { scrollTop, memo: memo as FollowMemo };
  const next: FollowMemo = {
    slide: now.slide,
    collapsed: now.collapsed,
    top: active >= 0 ? (offsets[active] ?? 0) : null,
    height: active >= 0 ? (rows[active]?.height ?? 0) : 0,
    viewport,
  };
  const reveal = (): number => (active >= 0 ? scrollToRow(offsets, rows, active, scrollTop, viewport) : scrollTop);
  if (!memo || memo.slide !== now.slide) return { scrollTop: reveal(), memo: next };
  if (!sameKeys(memo.collapsed, now.collapsed)) {
    const a = now.anchor;
    if (a && a.row >= 0) {
      const max = Math.max(0, now.total - viewport);
      return { scrollTop: Math.min(max, Math.max(0, (offsets[a.row] ?? 0) - a.screenY)), memo: next };
    }
    // pelo menu (Recolher/Expandir Tudo): o ativo que reapareceu fica à vista
    return { scrollTop: memo.top === null ? reveal() : scrollTop, memo: next };
  }
  if (
    active >= 0 &&
    memo.top !== null &&
    (memo.top !== next.top || memo.height !== next.height || memo.viewport !== viewport)
  ) {
    const before = now.lastScrollTop ?? scrollTop;
    const wasVisible = memo.top < before + memo.viewport && memo.top + memo.height > before;
    if (!wasVisible) return { scrollTop, memo: next };
    // o ativo fica no MESMO lugar da tela (proporcional à altura nova da linha) e à vista, mexendo o mínimo
    const screenY = memo.top - before;
    const ratio = memo.height > 0 ? next.height / memo.height : 1;
    const max = Math.max(0, now.total - viewport);
    const kept = Math.min(max, Math.max(0, Math.round((next.top ?? 0) - screenY * ratio)));
    return { scrollTop: scrollToRow(offsets, rows, active, kept, viewport), memo: next };
  }
  return { scrollTop, memo: next };
}

/**
 * Índice da linha do slide `id` (−1 se não está visível — seção recolhida). Um slide dentro de um bloco
 * recolhido (linha `custom` que o representa) está na linha do bloco.
 */
export function rowOfSlide(rows: readonly ThumbRow[], id: SlideId): number {
  return rows.findIndex((r) => (r.kind === 'slide' ? r.slide === id : r.kind === 'custom' && r.slides.includes(id)));
}
