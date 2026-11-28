/**
 * ÍNDICE DE TEXTO do projeto (Localizar, Substituir, `SlidePicker` — docs/EDITOR.md §3.3): a busca
 * do navegador não serve porque as miniaturas são virtualizadas. Puro (sem DOM).
 *
 * - Uma ENTRADA por slide visto, memoizada pela REFERÊNCIA do slide (`WeakMap`): o documento é
 *   imutável, então depois de um comando só os slides que mudaram são reindexados. Entrada =
 *   as partes pesquisáveis (texto das formas, rótulos de variável — só o texto LITERAL do modelo,
 *   `labelSearchText` —, nomes de objetos, anotações, nome do slide) + o "palheiro" (tudo junto)
 *   em até três sabores, cada um feito na 1ª busca que o pede (`haystack`): cru (Diferenciar
 *   maiúsculas de minúsculas), só sem CAIXA (o padrão: "esta" não acha "está") e sem caixa e sem
 *   ACENTO (Ignorar acentos e o `SlidePicker`: "acao" acha "Ação").
 * - Buscar = `indexOf` no palheiro de cada slide (o SUB inteiro em poucos ms) e, só nos slides
 *   que batem, as posições EXATAS por parte (com o mapa dobrado → original, para a substituição).
 * - "ep2 705" = capítulo + número ATUAL; "ep2 #705" / "original 705" = posição no .pptm
 *   (`origin.index`), que não muda quando se insere slide (as listas de bugs usam esta).
 * - `warmTextIndex`: aquece o índice em fatias pequenas depois de abrir (a 1ª busca no SUB não
 *   paga o índice frio de uma vez).
 */
import type { ChapterId, ObjectId, Project, Slide, SlideId } from '@vnbobo/format';
import {
  countFolded,
  findInText,
  fold,
  foldBy,
  foldModeOf,
  labelSearchText,
  type FoldMode,
  type MatchOptions,
} from '../doc/commands/find.ts';
import { isFullyLoaded, orderedSlideIds, placeOf, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { forEachViewedObject, objectText } from './names.ts';

export { findInText, fold, foldWithMap, type TextMatch } from '../doc/commands/find.ts';

/** Onde um texto pesquisável está. */
export type TextPartKind = 'text' | 'label' | 'objectName' | 'notes' | 'slideName';

export interface TextPart {
  readonly kind: TextPartKind;
  /** Objeto dono (texto, rótulo, nome de objeto). */
  readonly object?: ObjectId;
  /** O texto como é (o trecho mostrado na lista vem daqui). */
  readonly text: string;
  /**
   * Onde a busca procura, quando difere de `text` (MESMO comprimento: as posições valem nos dois):
   * no rótulo de variável, o modelo sem as expressões `{…}` (`labelSearchText`).
   */
  readonly search?: string;
}

export interface SlideTextEntry {
  readonly parts: readonly TextPart[];
  /** Palheiros (partes separadas por `\u0000`) por modo de comparação — `haystack` faz cada um. */
  hay?: Partial<Record<FoldMode, string>>;
}

export interface FindOptions extends MatchOptions {
  /** Onde procurar (padrão: tudo). A substituição usa só `text`/`label`. */
  kinds?: readonly TextPartKind[];
}

/** Partes que a SUBSTITUIÇÃO troca (texto das formas e rótulos de variável). */
export const REPLACEABLE_KINDS: readonly TextPartKind[] = ['text', 'label'];

/** O texto da parte em que a busca procura. */
export const searchTextOf = (p: TextPart): string => p.search ?? p.text;

// ---------------------------------------------------------------------------
// Entradas por slide
// ---------------------------------------------------------------------------

const SEP = '\u0000';
const memo = new WeakMap<Slide, SlideTextEntry>();

function buildEntry(doc: EditorDoc, id: SlideId, slide: Slide): SlideTextEntry {
  const parts: TextPart[] = [];
  if (slide.name) parts.push({ kind: 'slideName', text: slide.name });
  forEachViewedObject(doc, id, (o) => {
    const t = objectText(o);
    if (t) {
      if (o.kind === 'control') {
        const search = labelSearchText(t);
        parts.push({ kind: 'label', object: o.id, text: t, ...(search !== t ? { search } : {}) });
      } else parts.push({ kind: 'text', object: o.id, text: t });
    }
    if (o.name) parts.push({ kind: 'objectName', object: o.id, text: o.name });
  });
  if (slide.notes) parts.push({ kind: 'notes', text: slide.notes });
  return { parts };
}

/**
 * O palheiro do slide no modo (`exact`: cru; `case`: só sem caixa; `accents`: sem caixa e sem
 * acento), feito na 1ª busca que o pede e guardado na entrada. Dobrar por PARTE = dobrar o palheiro
 * inteiro (o separador é um "starter" sem caixa: a NFD, as marcas e a caixa não atravessam), e a
 * parte só ASCII cai no atalho do dobrar.
 */
export function haystack(e: SlideTextEntry, mode: FoldMode): string {
  const hay = (e.hay ??= {});
  let h = hay[mode];
  if (h === undefined) {
    h = e.parts.map((p) => foldBy(mode, searchTextOf(p))).join(SEP);
    hay[mode] = h;
  }
  return h;
}

/** Entrada do slide visto (memoizada pela referência do slide). `null` se não carregado. */
export function slideTextEntry(doc: EditorDoc, id: SlideId): SlideTextEntry | null {
  const slide = viewSlide(doc, id);
  if (!slide) return null;
  let e = memo.get(slide);
  if (!e) {
    e = buildEntry(doc, id, slide);
    // rascunhos do Immer não são chaves estáveis: só memoiza slides congelados (do documento)
    if (Object.isFrozen(slide)) memo.set(slide, e);
  }
  return e;
}

/** O slide já está no índice (entrada memoizada)? */
export function isIndexed(doc: EditorDoc, id: SlideId): boolean {
  const s = viewSlide(doc, id);
  return !!s && memo.has(s);
}

/** O slide pode ter a busca (`q` já dobrado pelo modo)? (filtro rápido pelo palheiro). */
function mayContain(e: SlideTextEntry, q: string, mode: FoldMode): boolean {
  return haystack(e, mode).includes(q);
}

// ---------------------------------------------------------------------------
// Busca
// ---------------------------------------------------------------------------

export interface TextHit {
  readonly slide: SlideId;
  /** Índice da parte em `SlideTextEntry.parts`. */
  readonly part: number;
  readonly kind: TextPartKind;
  readonly object?: ObjectId;
  readonly start: number;
  readonly end: number;
  /** Trecho em volta (uma linha), com a ocorrência entre `[ ]` nos índices `mark`. */
  readonly snippet: string;
  readonly mark: readonly [number, number];
}

/** Trecho de até ~`width` caracteres em volta de [start, end). */
export function snippetOf(
  text: string,
  start: number,
  end: number,
  width = 64,
): { text: string; mark: [number, number] } {
  const pad = Math.max(8, Math.floor((width - (end - start)) / 2));
  const a = Math.max(0, start - pad);
  const b = Math.min(text.length, end + pad);
  const flat = (s: string): string => s.replace(/\s/g, ' ');
  const pre = (a > 0 ? '…' : '') + flat(text.slice(a, start));
  const hit = flat(text.slice(start, end));
  const post = flat(text.slice(end, b)) + (b < text.length ? '…' : '');
  return { text: pre + hit + post, mark: [pre.length, pre.length + hit.length] };
}

/** Quantas ocorrências há num slide (sem montar trechos — contagem rápida). */
export function countInSlide(doc: EditorDoc, id: SlideId, query: string, opts: FindOptions = {}): number {
  const e = slideTextEntry(doc, id);
  if (!e || !query) return 0;
  const mode = foldModeOf(opts);
  const q = foldBy(mode, query);
  if (!q || !mayContain(e, q, mode)) return 0;
  // o separador (\u0000) nunca faz parte da busca: contar no palheiro = contar por parte (com a
  // mesma regra das marcas do `findInText`)
  if (!opts.wholeWord && !opts.kinds) return countFolded(haystack(e, mode), q, mode);
  let n = 0;
  for (const p of e.parts) {
    if (opts.kinds && !opts.kinds.includes(p.kind)) continue;
    n += findInText(searchTextOf(p), query, opts).length;
  }
  return n;
}

/** Ocorrências num slide (todas as partes, na ordem das partes). */
export function hitsInSlide(doc: EditorDoc, id: SlideId, query: string, opts: FindOptions = {}): TextHit[] {
  const e = slideTextEntry(doc, id);
  if (!e || !query) return [];
  const mode = foldModeOf(opts);
  if (!mayContain(e, foldBy(mode, query), mode)) return [];
  const out: TextHit[] = [];
  e.parts.forEach((p, part) => {
    if (opts.kinds && !opts.kinds.includes(p.kind)) return;
    for (const m of findInText(searchTextOf(p), query, opts)) {
      const sn = snippetOf(p.text, m.start, m.end);
      out.push({
        slide: id,
        part,
        kind: p.kind,
        ...(p.object ? { object: p.object } : {}),
        start: m.start,
        end: m.end,
        snippet: sn.text,
        mark: sn.mark,
      });
    }
  });
  return out;
}

export interface SearchResult {
  /** Ocorrências na ordem do documento (até `limit`). */
  hits: TextHit[];
  /** Total de ocorrências e de slides com ocorrência (sem limite). */
  total: number;
  slides: number;
  /** Slides ainda não carregados (a busca não os viu). */
  unloaded: number;
  ms: number;
}

/**
 * Procura `query` no projeto (slides carregados, na ordem do documento). `limit` = máximo de
 * ocorrências devolvidas (a contagem é sempre total).
 */
export function searchDoc(
  doc: EditorDoc,
  query: string,
  opts: FindOptions = {},
  limit = 500,
  now: () => number = () => performance.now(),
): SearchResult {
  const t0 = now();
  const hits: TextHit[] = [];
  let total = 0;
  let slides = 0;
  let unloaded = 0;
  if (!query) return { hits, total, slides, unloaded, ms: 0 };
  const mode = foldModeOf(opts);
  const fq = foldBy(mode, query);
  for (const id of orderedSlideIds(doc.project)) {
    const e = slideTextEntry(doc, id);
    if (!e) {
      unloaded++;
      continue;
    }
    if (!mayContain(e, fq, mode)) continue;
    // depois do limite só conta (sem montar trechos): "a" no SUB = 48 mil ocorrências
    if (hits.length >= limit) {
      const n = countInSlide(doc, id, query, opts);
      if (n) {
        slides++;
        total += n;
      }
      continue;
    }
    const found = hitsInSlide(doc, id, query, opts);
    if (!found.length) continue;
    slides++;
    total += found.length;
    for (const h of found) if (hits.length < limit) hits.push(h);
  }
  return { hits, total, slides, unloaded, ms: now() - t0 };
}

/**
 * Slides cujo texto/nome/anotação contém `query`, na ordem do documento (o `SlidePicker` passa
 * `ignoreAccents`: procurar slide não troca nada).
 */
export function slidesMatching(doc: EditorDoc, query: string, opts: FindOptions = {}): SlideId[] {
  if (!query.trim()) return [];
  const mode = foldModeOf(opts);
  const fq = foldBy(mode, query);
  if (!fq) return [];
  const out: SlideId[] = [];
  for (const id of orderedSlideIds(doc.project)) {
    const e = slideTextEntry(doc, id);
    if (!e || !mayContain(e, fq, mode)) continue;
    const has =
      opts.wholeWord || opts.kinds
        ? hitsInSlide(doc, id, query, opts).length > 0
        : countFolded(haystack(e, mode), fq, mode, 1) > 0;
    if (has) out.push(id);
  }
  return out;
}

// ---------------------------------------------------------------------------
// "ep2 705" / "ep2 #705" / "original 705"
// ---------------------------------------------------------------------------

export interface NumberQuery {
  /** Capítulo pedido (ausente = o atual, ou todos para a posição original). */
  chapter?: ChapterId;
  /** `true` = posição no .pptm (`origin.index`); `false` = número ATUAL no capítulo. */
  original: boolean;
  n: number;
}

/** Texto dobrado (sem acento/maiúscula) com os espaços normalizados. */
const words = (s: string): string => fold(s).replace(/\s+/g, ' ').trim();

/**
 * O capítulo que as palavras nomeiam: o ID ("a-travessia", "cap1"), o TÍTULO que o autor vê ("A Travessia",
 * "Capítulo 1" — com ou sem espaços) ou, se só um capítulo tem, um pedaço do título com palavras inteiras
 * ("travessia"; 3+ letras). W19 (autor-07): antes só o 1º token e o título sem espaços ("atravessia").
 */
function chapterOf(project: Project, tokens: readonly string[]): ChapterId | null {
  const q = words(tokens.join(' '));
  if (!q) return null;
  const compact = q.replace(/ /g, '');
  const byId = project.chapters.find((c) => fold(c.id) === q || fold(c.id) === compact);
  if (byId) return byId.id;
  const byTitle = project.chapters.find((c) => words(c.title) === q || words(c.title).replace(/ /g, '') === compact);
  if (byTitle) return byTitle.id;
  if (q.length < 3) return null;
  const part = project.chapters.filter((c) => ` ${words(c.title)} `.includes(` ${q} `));
  return part.length === 1 ? (part[0] as Project['chapters'][number]).id : null;
}

/**
 * Lê "705", "#705", "original 705", "ep2 705", "ep2 #705", "ep2 original 705", "slide 12" e, W19 (autor-07), o
 * capítulo pelo TÍTULO de várias palavras ("A Travessia 50", "Capítulo 1 slide 3", "O Retorno #10").
 * `null` = não é uma busca por número.
 */
export function parseNumberQuery(project: Project, query: string): NumberQuery | null {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 12) return null;
  let original = false;
  let num = tokens[tokens.length - 1] as string;
  if (num.startsWith('#')) {
    original = true;
    num = num.slice(1);
  }
  if (!/^\d{1,6}$/.test(num)) return null;
  const n = Number(num);
  if (n < 1) return null;
  let head = tokens.slice(0, -1);
  const w = head.length ? fold(head[head.length - 1] as string) : '';
  if (w === 'original' || w === 'orig') {
    original = true;
    head = head.slice(0, -1);
  } else if (w === 'slide') head = head.slice(0, -1);
  if (!head.length) return { original, n };
  const chapter = chapterOf(project, head);
  return chapter ? { chapter, original, n } : null;
}

export interface NumberHit {
  slide: SlideId;
  chapter: ChapterId;
  /** Número ATUAL no capítulo. */
  number: number;
  /** Posição no .pptm (quando a busca foi pela original). */
  originalIndex?: number;
}

/**
 * Slides que respondem a uma busca por número. Número atual sem capítulo = no capítulo de
 * `currentChapter` (o do slide selecionado). Posição original sem capítulo = em todos os
 * capítulos (cada um era um .pptm).
 */
export function numberHits(doc: EditorDoc, q: NumberQuery, currentChapter?: ChapterId | null): NumberHit[] {
  const out: NumberHit[] = [];
  const chapters = doc.project.chapters.filter((c) =>
    q.chapter ? c.id === q.chapter : q.original ? true : !currentChapter || c.id === currentChapter,
  );
  for (const c of chapters) {
    const ids = c.sections.flatMap((s) => s.slides);
    if (!q.original) {
      const id = ids[q.n - 1];
      if (id) out.push({ slide: id, chapter: c.id, number: q.n });
      continue;
    }
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k] as SlideId;
      if (viewSlide(doc, id)?.origin?.index === q.n) {
        out.push({ slide: id, chapter: c.id, number: k + 1, originalIndex: q.n });
      }
    }
  }
  return out;
}

/** Capítulo do slide (ou null). */
export function chapterOfSlide(doc: EditorDoc, id: SlideId | null): ChapterId | null {
  return id ? (placeOf(doc.project, id)?.chapter ?? null) : null;
}

// ---------------------------------------------------------------------------
// Aquecimento em fatias
// ---------------------------------------------------------------------------

export interface WarmOptions {
  /** Orçamento por fatia (ms). Padrão 8. */
  sliceMs?: number;
  /** Agenda a próxima fatia (padrão: `setTimeout(…, 0)`). */
  schedule?: (fn: () => void) => void;
  signal?: AbortSignal;
  now?: () => number;
}

/** Palheiros aquecidos: o do Localizar (só sem caixa, o padrão) e o do `SlidePicker` (sem acento). */
const WARM_MODES: readonly FoldMode[] = ['case', 'accents'];

/**
 * Indexa os slides carregados em fatias de `sliceMs` (sem travar a interface), com os palheiros do
 * Localizar e do `SlidePicker`. Termina quando todos estão no índice; devolve quantos indexou e o
 * tempo total de CPU.
 */
export function warmTextIndex(doc: EditorDoc, opts: WarmOptions = {}): Promise<{ indexed: number; cpuMs: number }> {
  const slice = opts.sliceMs ?? 8;
  const schedule = opts.schedule ?? ((fn: () => void) => void setTimeout(fn, 0));
  const now = opts.now ?? (() => performance.now());
  const ids = orderedSlideIds(doc.project);
  let i = 0;
  let indexed = 0;
  let cpu = 0;
  return new Promise((done) => {
    const step = (): void => {
      if (opts.signal?.aborted) return done({ indexed, cpuMs: cpu });
      const t0 = now();
      while (i < ids.length && now() - t0 < slice) {
        const id = ids[i++] as SlideId;
        if (!viewSlide(doc, id)) continue;
        const fresh = !isIndexed(doc, id);
        const e = slideTextEntry(doc, id);
        // entrada nova, ou feita por uma busca de outro modo: os palheiros que faltam
        if (e) for (const m of WARM_MODES) haystack(e, m);
        if (fresh) indexed++;
      }
      cpu += now() - t0;
      if (i < ids.length) schedule(step);
      else done({ indexed, cpuMs: cpu });
    };
    step();
  });
}

/** O índice cobre o projeto inteiro (tudo carregado e indexado)? */
export function indexComplete(doc: EditorDoc): boolean {
  return isFullyLoaded(doc) && orderedSlideIds(doc.project).every((id) => isIndexed(doc, id));
}
