/**
 * Grade da CLASSIFICAÇÃO DE SLIDES (Exibir › Classificação de Slides — docs/EDITOR.md §3.3): as
 * mesmas seções recolhíveis da faixa, com os slides em LINHAS de N colunas; virtualizada por
 * linha (as mesmas funções de janela visível de `virtual.ts`). Puro.
 */
import type { ChapterId, Project, SectionId, SlideId } from '@vnbobo/format';
import type { DropTarget } from './drag.ts';
import { rowAt } from './virtual.ts';

export interface GridCell {
  slide: SlideId;
  /** Posição na seção (0-based). */
  index: number;
  /** Número no capítulo (1-based, contando ocultos). */
  number: number;
}

export type GridRow =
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
  | { kind: 'cells'; key: string; chapter: ChapterId; section: SectionId; cells: GridCell[]; height: number };

export interface GridMetrics {
  /** Colunas. */
  cols: number;
  /** Largura da miniatura e da célula (miniatura + espaço). */
  thumbW: number;
  cellW: number;
  /** Altura da linha de células (miniatura + número/nome + espaço). */
  cellH: number;
  /** Margem esquerda da grade. */
  pad: number;
  header: number;
}

/** Métricas para a largura disponível (`width` px) e a largura de miniatura desejada. */
export function gridMetrics(width: number, stage: { w: number; h: number }, thumbW = 200): GridMetrics {
  const gap = 24;
  const pad = 16;
  const cols = Math.max(1, Math.floor((width - pad * 2 + gap) / (thumbW + gap)));
  const thumbH = Math.round((thumbW * stage.h) / stage.w);
  return { cols, thumbW, cellW: thumbW + gap, cellH: thumbH + 40, pad, header: 28 };
}

/** Linhas da grade (seções recolhidas mostram só o cabeçalho). */
export function buildGrid(project: Project, collapsed: ReadonlySet<string>, m: GridMetrics): GridRow[] {
  const rows: GridRow[] = [];
  const multi = project.chapters.length > 1;
  for (const c of project.chapters) {
    const total = c.sections.reduce((n, s) => n + s.slides.length, 0);
    if (multi)
      rows.push({ kind: 'chapter', key: `c:${c.id}`, chapter: c.id, title: c.title, slides: total, height: m.header });
    let number = 0;
    for (const s of c.sections) {
      const key = `${c.id}/${s.id}`;
      const isCollapsed = collapsed.has(key);
      rows.push({
        kind: 'section',
        key: `s:${key}`,
        chapter: c.id,
        section: s.id,
        title: s.title,
        slides: s.slides.length,
        collapsed: isCollapsed,
        height: m.header,
      });
      const cells = s.slides.map((slide, index) => ({ slide, index, number: number + index + 1 }));
      number += s.slides.length;
      if (isCollapsed) continue;
      for (let i = 0; i < cells.length; i += m.cols) {
        rows.push({
          kind: 'cells',
          key: `r:${key}:${i}`,
          chapter: c.id,
          section: s.id,
          cells: cells.slice(i, i + m.cols),
          height: m.cellH,
        });
      }
    }
  }
  return rows;
}

/** Linha da grade onde o slide está (−1 = seção recolhida). */
export function gridRowOf(rows: readonly GridRow[], slide: SlideId): number {
  return rows.findIndex((r) => r.kind === 'cells' && r.cells.some((c) => c.slide === slide));
}

export interface GridDrop extends DropTarget {
  /** X da linha indicadora vertical (entre células); `null` = linha horizontal (cabeçalho). */
  lineX: number | null;
}

/**
 * Onde soltar com o ponteiro em (x, y) do conteúdo da grade: metade esquerda de uma célula = antes
 * dela, direita = depois; depois da última célula de uma linha = depois dela; cabeçalho de seção
 * = início (aberta) ou fim (recolhida) dela.
 */
export function gridDropTarget(
  project: Project,
  rows: readonly GridRow[],
  offsets: readonly number[],
  m: GridMetrics,
  x: number,
  y: number,
): GridDrop | null {
  if (!rows.length) return null;
  const i = rowAt(offsets, rows, Math.max(0, y));
  const row = rows[i] as GridRow;
  const top = offsets[i] as number;
  if (row.kind === 'cells') {
    const rel = x - m.pad;
    const col = Math.max(0, Math.floor(rel / m.cellW));
    let index: number;
    let slot: number;
    if (col >= row.cells.length) {
      // à direita da última célula da linha: depois dela
      index = (row.cells[row.cells.length - 1] as GridCell).index + 1;
      slot = row.cells.length;
    } else {
      const cell = row.cells[col] as GridCell;
      const after = rel - col * m.cellW > m.thumbW / 2;
      index = after ? cell.index + 1 : cell.index;
      slot = after ? col + 1 : col;
    }
    return {
      chapter: row.chapter,
      section: row.section,
      index,
      lineY: top,
      lineX: m.pad + slot * m.cellW - (m.cellW - m.thumbW) / 2,
    };
  }
  if (row.kind === 'section') {
    return {
      chapter: row.chapter,
      section: row.section,
      index: row.collapsed ? row.slides : 0,
      lineY: top + row.height,
      lineX: null,
    };
  }
  const first = project.chapters.find((c) => c.id === row.chapter)?.sections[0];
  return first ? { chapter: row.chapter, section: first.id, index: 0, lineY: top + row.height, lineX: null } : null;
}
