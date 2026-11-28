/**
 * ARRASTAR para reordenar e Ctrl+↑/↓ na faixa de miniaturas (docs/EDITOR.md §3.3). Puro: o
 * destino vem das LINHAS virtualizadas (não dos elementos montados — a linha arrastada pode sair
 * da tela durante a rolagem automática), em coordenadas do CONTEÚDO da faixa.
 *
 * O destino é o do `moveSlides` do núcleo: `{ capítulo, seção, índice }` com o índice ANTES de
 * tirar os slides movidos (= onde a linha indicadora está).
 */
import type { ChapterId, Project, SectionId, SlideId } from '@vnbobo/format';
import { placeOf } from '../doc/model.ts';
import { rowAt, type ThumbRow } from './virtual.ts';

export interface MoveTo {
  chapter: ChapterId;
  section: SectionId;
  /** Posição na seção ANTES de tirar os slides movidos. */
  index: number;
}

export interface DropTarget extends MoveTo {
  /** Y (conteúdo da faixa) da linha indicadora de soltar. */
  lineY: number;
}

/** Os slides arrastados: a seleção (na ordem do documento) se o slide está nela; senão só ele. */
export function dragSet(project: Project, selected: readonly SlideId[], grabbed: SlideId): SlideId[] {
  if (!selected.includes(grabbed)) return [grabbed];
  return inDocOrder(project, selected);
}

/** IDs existentes, sem repetir, na ordem do documento. */
export function inDocOrder(project: Project, ids: readonly SlideId[]): SlideId[] {
  const found = [...new Set(ids)].flatMap((id) => {
    const p = placeOf(project, id);
    return p ? [{ id, ci: p.ci, n: p.number }] : [];
  });
  return found.sort((a, b) => a.ci - b.ci || a.n - b.n).map((f) => f.id);
}

/**
 * Onde soltar com o ponteiro em `y` (conteúdo): metade de cima de uma miniatura = antes dela,
 * metade de baixo = depois; cabeçalho de seção aberta = início da seção; de seção RECOLHIDA =
 * fim dela; cabeçalho de capítulo = início da 1ª seção. Abaixo da última linha = depois dela.
 */
export function dropTarget(
  project: Project,
  rows: readonly ThumbRow[],
  offsets: readonly number[],
  y: number,
): DropTarget | null {
  if (!rows.length) return null;
  const i = rowAt(offsets, rows, Math.max(0, y));
  const row = rows[i] as ThumbRow;
  const top = offsets[i] as number;
  const bottom = top + row.height;
  if (row.kind === 'slide') {
    const upper = y < top + row.height / 2;
    return {
      chapter: row.chapter,
      section: row.section,
      index: upper ? row.index : row.index + 1,
      lineY: upper ? top : bottom,
    };
  }
  if (row.kind === 'section') {
    return { chapter: row.chapter, section: row.section, index: row.collapsed ? row.slides : 0, lineY: bottom };
  }
  if (row.kind === 'custom') {
    // bloco de uma camada (F5): metade de cima = antes do 1º slide dele; de baixo = depois do último
    const upper = y < top + row.height / 2;
    return {
      chapter: row.chapter,
      section: row.section,
      index: upper ? row.index : row.index + row.slides.length,
      lineY: upper ? top : bottom,
    };
  }
  const chapter = project.chapters.find((c) => c.id === row.chapter);
  const first = chapter?.sections[0];
  return first ? { chapter: row.chapter, section: first.id, index: 0, lineY: bottom } : null;
}

/** Ordem das seções depois de mover (a mesma conta do `moveSlides`). */
function simulate(project: Project, ids: readonly SlideId[], to: MoveTo): Map<string, readonly SlideId[]> | null {
  const moving = new Set(ids);
  const target = project.chapters.find((c) => c.id === to.chapter)?.sections.find((s) => s.id === to.section);
  if (!target) return null;
  let index = to.index;
  for (const id of target.slides.slice(0, to.index)) if (moving.has(id)) index--;
  const out = new Map<string, readonly SlideId[]>();
  for (const c of project.chapters) {
    for (const s of c.sections) {
      const key = `${c.id}/${s.id}`;
      const kept = s.slides.filter((id) => !moving.has(id));
      if (c.id === to.chapter && s.id === to.section) {
        const at = Math.max(0, Math.min(index, kept.length));
        out.set(key, [...kept.slice(0, at), ...ids, ...kept.slice(at)]);
      } else out.set(key, kept);
    }
  }
  return out;
}

/** Mover `ids` (ordem do documento) para `to` muda alguma coisa? (soltar no lugar = não) */
export function wouldChange(project: Project, ids: readonly SlideId[], to: MoveTo): boolean {
  const after = simulate(project, ids, to);
  if (!after) return false;
  for (const c of project.chapters) {
    for (const s of c.sections) {
      const next = after.get(`${c.id}/${s.id}`) ?? [];
      if (next.length !== s.slides.length || next.some((id, i) => id !== s.slides[i])) return true;
    }
  }
  return false;
}

/**
 * Destino do Ctrl+↑ (`dir` −1) / Ctrl+↓ (+1): um passo para cima/baixo DENTRO do capítulo; no
 * limite de uma seção, o passo é entrar na seção vizinha (fim da de cima / início da de baixo),
 * como no PowerPoint. `null` = já está no limite do capítulo.
 */
export function nudgeTarget(project: Project, ids: readonly SlideId[], dir: -1 | 1): MoveTo | null {
  const order = inDocOrder(project, ids);
  const edge = order[dir < 0 ? 0 : order.length - 1];
  const p = edge ? placeOf(project, edge) : null;
  if (!p) return null;
  const chapter = project.chapters[p.ci];
  const sec = chapter?.sections[p.si];
  if (!chapter || !sec) return null;
  let to: MoveTo | null = null;
  if (dir < 0) {
    if (p.index > 0) to = { chapter: chapter.id, section: sec.id, index: p.index - 1 };
    else {
      const prev = chapter.sections[p.si - 1];
      if (prev) to = { chapter: chapter.id, section: prev.id, index: prev.slides.length };
    }
  } else if (p.index < sec.slides.length - 1) to = { chapter: chapter.id, section: sec.id, index: p.index + 2 };
  else {
    const next = chapter.sections[p.si + 1];
    if (next) to = { chapter: chapter.id, section: next.id, index: 0 };
  }
  return to && wouldChange(project, order, to) ? to : null;
}

/**
 * Rolagem automática ao arrastar perto da borda: px por quadro (negativo = para cima). Zona de
 * `edge` px; mais perto da borda (ou fora da faixa) = mais rápido, até `max`.
 */
export function autoScrollStep(clientY: number, top: number, bottom: number, edge = 48, max = 28): number {
  if (bottom - top < edge * 3) edge = Math.max(8, (bottom - top) / 3);
  if (clientY < top + edge) {
    const k = Math.min(1, (top + edge - clientY) / edge);
    return -Math.ceil(max * k * k);
  }
  if (clientY > bottom - edge) {
    const k = Math.min(1, (clientY - (bottom - edge)) / edge);
    return Math.ceil(max * k * k);
  }
  return 0;
}
