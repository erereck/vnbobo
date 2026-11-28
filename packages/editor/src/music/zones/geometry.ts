/**
 * Geometria das ZONAS DE MÚSICA na faixa de miniaturas (V06 — `zones.strip.tsx`). PURO: das linhas da faixa (já
 * reescritas pelas outras camadas — blocos recolhidos da V09 são linhas `custom`) e dos trechos de música
 * (`doc/commands/music-zones.ts`) saem as BARRAS (uma por zona/silêncio, do 1º ao último slide que tem linha), as
 * BORDAS arrastáveis e, durante o arrastar, a borda mais perto do ponteiro.
 *
 * Cada linha cobre uma faixa de índices do capítulo: a de slide, o slide; a `custom`, os slides do bloco; o cabeçalho
 * de uma seção RECOLHIDA, os slides da seção (a barra passa por ele); cabeçalho expandido e de capítulo, nenhum.
 */
import type { ChapterId } from '@vnbobo/format';
import type { ChapterMusic, MusicMap, MusicRun } from '../../doc/commands/music-zones.ts';
import { rowAt, type ThumbRow } from '../../thumbnails/virtual.ts';

/** Recuo da barra dentro da linha de slide (o mesmo da moldura: 6 px em cima, 8 embaixo). */
export const SLIDE_INSET = { top: 6, bottom: 8 } as const;
/** Recuo nas outras linhas (bloco, cabeçalho recolhido). */
export const OTHER_INSET = 3;

/** Uma barra (zona de música ou silêncio) em px do conteúdo da faixa. */
export interface ZoneSpan {
  /** `<capítulo>:<índice do 1º slide>` — estável enquanto a zona começa no mesmo slide. */
  readonly key: string;
  readonly music: ChapterMusic;
  readonly run: MusicRun;
  readonly top: number;
  readonly bottom: number;
}

/** Uma borda arrastável. Numa borda COMPARTILHADA (zona colada em zona/silêncio), a borda de baixo da de cima. */
export interface ZoneHandle {
  readonly key: string;
  readonly music: ChapterMusic;
  /** O trecho cuja borda anda e qual borda. */
  readonly run: MusicRun;
  readonly edge: 'start' | 'end';
  /** O trecho do outro lado, se também for zona/silêncio. */
  readonly other: MusicRun | null;
  /** Índice (no capítulo) do 1º slide DEPOIS da borda. */
  readonly boundary: number;
  readonly y: number;
}

/** Onde cada linha cai nos capítulos. */
interface RowCover {
  readonly music: ChapterMusic | null;
  readonly lo: number;
  readonly hi: number;
}

export interface ZoneLayout {
  readonly spans: readonly ZoneSpan[];
  readonly handles: readonly ZoneHandle[];
  /** Linha de cada índice, por capítulo (−1 = sem linha). */
  readonly rowOfIndex: ReadonlyMap<ChapterId, Int32Array>;
  /** O que cada linha cobre. */
  readonly cover: readonly RowCover[];
}

const explicit = (r: MusicRun | null | undefined): r is MusicRun => !!r && (r.kind === 'track' || r.kind === 'silence');

function coverOf(map: MusicMap, row: ThumbRow): RowCover {
  if (row.kind === 'slide') {
    const w = map.where(row.slide);
    return w ? { music: w.music, lo: w.index, hi: w.index + 1 } : { music: null, lo: 0, hi: 0 };
  }
  if (row.kind === 'custom') {
    const a = row.slides.length ? map.where(row.slides[0] as string) : null;
    const b = row.slides.length ? map.where(row.slides[row.slides.length - 1] as string) : null;
    return a && b && a.music === b.music
      ? { music: a.music, lo: a.index, hi: b.index + 1 }
      : { music: null, lo: 0, hi: 0 };
  }
  const music = map.chapters.find((m) => m.chapter === row.chapter) ?? null;
  if (row.kind === 'section' && music) {
    const r = music.sections.get(`${row.chapter}/${row.section}`);
    if (r) return row.collapsed ? { music, lo: r[0], hi: r[1] } : { music, lo: r[0], hi: r[0] };
  }
  return { music, lo: 0, hi: 0 };
}

const rowBottom = (rows: readonly ThumbRow[], offsets: readonly number[], r: number): number =>
  (offsets[r] ?? 0) + (rows[r]?.height ?? 0);

/**
 * Y da borda antes do índice `p` de um capítulo (`at` = linha de cada índice): o fim da linha do slide de cima (ou o
 * topo da linha do de baixo, no início). Borda DENTRO de uma linha (bloco recolhido, seção recolhida): `null`, ou o
 * topo dessa linha com `inside`.
 */
function edgeYIn(
  at: Int32Array,
  n: number,
  rows: readonly ThumbRow[],
  offsets: readonly number[],
  p: number,
  inside: boolean,
): number | null {
  const before = p > 0 ? (at[p - 1] as number) : -1;
  const after = p < n ? (at[p] as number) : -1;
  if (before >= 0 && before === after) return inside ? (offsets[before] ?? 0) : null;
  if (before >= 0) return rowBottom(rows, offsets, before);
  if (after >= 0) return offsets[after] ?? 0;
  return null;
}

/** Barras e bordas para as linhas atuais (memoize por `map`, `rows` e `offsets`: rolar não muda nada disto). */
export function zoneLayout(map: MusicMap, rows: readonly ThumbRow[], offsets: readonly number[]): ZoneLayout {
  const cover = rows.map((r) => coverOf(map, r));
  const rowOfIndex = new Map<ChapterId, Int32Array>();
  for (const m of map.chapters) rowOfIndex.set(m.chapter, new Int32Array(m.ids.length).fill(-1));
  cover.forEach((c, r) => {
    if (!c.music) return;
    const a = rowOfIndex.get(c.music.chapter) as Int32Array;
    for (let i = c.lo; i < c.hi; i++) a[i] = r;
  });
  const top = (r: number): number => (offsets[r] ?? 0) + (rows[r]?.kind === 'slide' ? SLIDE_INSET.top : OTHER_INSET);
  const spans: ZoneSpan[] = [];
  const handles: ZoneHandle[] = [];
  for (const music of map.chapters) {
    const at = rowOfIndex.get(music.chapter) as Int32Array;
    const n = music.ids.length;
    const edgeY = (p: number): number | null => edgeYIn(at, n, rows, offsets, p, false);
    for (const run of music.runs) {
      if (!explicit(run)) continue;
      let first = -1;
      let last = -1;
      for (let i = run.start; i <= run.end; i++) {
        const r = at[i] as number;
        if (r < 0) continue;
        if (first < 0) first = r;
        last = r;
      }
      if (first < 0) continue;
      const lastRow = rows[last];
      const lastFull = lastRow?.kind === 'slide';
      spans.push({
        key: `${music.chapter}:${run.start}`,
        music,
        run,
        top: top(first),
        bottom: rowBottom(rows, offsets, last) - (lastFull ? SLIDE_INSET.bottom : OTHER_INSET),
      });
      // borda de cima: só se o vizinho de cima NÃO é zona (senão a borda é a de baixo dele)
      const above = run.start > 0 ? (music.runs[music.runIndex[run.start - 1] as number] ?? null) : null;
      if (!explicit(above)) {
        const y = edgeY(run.start);
        if (y !== null) {
          handles.push({
            key: `${music.chapter}:${run.start}:s`,
            music,
            run,
            edge: 'start',
            other: null,
            boundary: run.start,
            y,
          });
        }
      }
      const y = edgeY(run.end + 1);
      if (y !== null) {
        const below = run.end + 1 < n ? (music.runs[music.runIndex[run.end + 1] as number] ?? null) : null;
        handles.push({
          key: `${music.chapter}:${run.start}:e`,
          music,
          run,
          edge: 'end',
          other: explicit(below) ? below : null,
          boundary: run.end + 1,
          y,
        });
      }
    }
  }
  spans.sort((a, b) => a.top - b.top);
  handles.sort((a, b) => a.y - b.y);
  return { spans, handles, rowOfIndex, cover };
}

/** Barras que cruzam a faixa vertical `[top, bottom]` (a janela montada). */
export function visibleSpans<T extends { top: number; bottom: number }>(
  spans: readonly T[],
  top: number,
  bottom: number,
): T[] {
  // ordenadas e sem sobreposição: busca binária pelo 1º que termina depois de `top`
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((spans[mid] as T).bottom < top) lo = mid + 1;
    else hi = mid;
  }
  const out: T[] = [];
  for (let i = lo; i < spans.length && (spans[i] as T).top <= bottom; i++) out.push(spans[i] as T);
  return out;
}

/** Bordas dentro de `[top, bottom]`. */
export function visibleHandles(handles: readonly ZoneHandle[], top: number, bottom: number): ZoneHandle[] {
  return handles.filter((h) => h.y >= top && h.y <= bottom);
}

/** A borda (entre slides) mais perto de `y`, no capítulo do trecho arrastado. */
export interface BoundaryHit {
  /** Índice do 1º slide DEPOIS da borda (0…n). */
  readonly boundary: number;
  readonly y: number;
}

/**
 * Borda mais perto do ponteiro (`y` em px do conteúdo) entre os slides do capítulo `music`: na linha sob o ponteiro, a
 * metade de cima dá a borda ANTES dos slides dela e a de baixo, DEPOIS; fora do capítulo, a 1ª ou a última borda dele.
 */
export function boundaryAt(
  layout: ZoneLayout,
  rows: readonly ThumbRow[],
  offsets: readonly number[],
  music: ChapterMusic,
  y: number,
): BoundaryHit | null {
  if (!rows.length) return null;
  const mine: number[] = [];
  layout.cover.forEach((c, r) => {
    if (c.music === music) mine.push(r);
  });
  if (!mine.length) return null;
  const firstRow = mine[0] as number;
  const lastRow = mine[mine.length - 1] as number;
  let r = rowAt(offsets, rows, y);
  if (r < firstRow || (r === firstRow && y < (offsets[firstRow] ?? 0))) r = firstRow;
  if (r > lastRow) r = lastRow;
  const c = layout.cover[r] as RowCover;
  if (c.music !== music) {
    // linha de outro capítulo no meio (não acontece: capítulos são contíguos) — a borda mais perto do fim
    return { boundary: music.ids.length, y: rowBottom(rows, offsets, lastRow) };
  }
  const t = offsets[r] ?? 0;
  const b = rowBottom(rows, offsets, r);
  return y < (t + b) / 2 ? { boundary: c.lo, y: t } : { boundary: c.hi, y: b };
}

/** Y da borda antes do índice `p` do capítulo (para desenhar a prévia depois de limitar o arrastar). */
export function boundaryY(
  layout: ZoneLayout,
  rows: readonly ThumbRow[],
  offsets: readonly number[],
  music: ChapterMusic,
  p: number,
): number | null {
  const at = layout.rowOfIndex.get(music.chapter);
  return at ? edgeYIn(at, music.ids.length, rows, offsets, p, true) : null;
}

/**
 * Para onde a borda vai (limitada para o trecho ficar com pelo menos 1 slide): o novo 1º slide (`start`) ou o novo
 * último (`end`), como índice do capítulo.
 */
export function clampEdge(run: MusicRun, edge: 'start' | 'end', boundary: number, n: number): number {
  if (edge === 'end') return Math.max(run.start, Math.min(n - 1, boundary - 1));
  return Math.max(0, Math.min(run.end, boundary));
}
