/**
 * Índice de REFERÊNCIAS (quem aponta para quem) para AVISAR e CORRIGIR ao excluir slides e
 * objetos (docs/EDITOR.md §8.7). Usa `forEachReference` do formato — a lista única de "onde há
 * ID" — com memória POR SLIDE (`WeakMap` pela referência imutável do documento): depois de um
 * comando só os slides que mudaram são revisitados. O 1º índice do projeto inteiro é AQUECIDO
 * em fatias ociosas depois da abertura (`createRefsWarmer`) para a 1ª exclusão não pagar tudo
 * de uma vez.
 *
 * Também os LINKS RELATIVOS (`next`/`prev` explícitos, §8.7): inserir, mover, excluir ou ocultar
 * slides muda o destino deles sem aviso — `relativeLinkChanges` lista os que mudaram e
 * `relativeLinkNotice` monta o aviso com "Fixar destino antigo" (comando `fixRelativeLinks`).
 * Puro (sem DOM).
 */
import {
  forEachAction,
  forEachObject,
  forEachReference,
  resolveSequential,
  type ChapterId,
  type ObjectId,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { docIndex, placeOf, type EditorDoc } from './model.ts';

/** Referências (não definições) que um slide FAZ. */
export interface SlideRefs {
  readonly slides: readonly SlideId[];
  readonly objects: readonly ObjectId[];
}

const memo = new WeakMap<Slide, SlideRefs>();

/**
 * Referências que o slide faz (memoizado pela referência do slide; seguro com objetos congelados). A herança
 * (`inherits.from`, F5) NÃO entra: não é navegação — "quem leva a este slide" (Morph, links relativos, excluir)
 * não conta as falas que herdam dele (W9, pedido 4 da V02).
 */
export function refsOf(slide: Slide): SlideRefs {
  let r = memo.get(slide);
  if (!r) {
    const slides: SlideId[] = [];
    const objects: ObjectId[] = [];
    forEachReference(slide, (ref) => {
      if (ref.definition || ref.where === 'inherits.from') return;
      (ref.kind === 'slide' ? slides : objects).push(ref.id);
    });
    r = { slides, objects };
    // rascunhos do Immer não são chaves estáveis: só memoiza objetos congelados (do documento)
    if (Object.isFrozen(slide)) memo.set(slide, r);
  }
  return r;
}

/** Quem aponta para cada alvo: alvo → slides de origem (um por ocorrência). */
export type IncomingRefs = Map<string, SlideId[]>;

function collect(
  doc: EditorDoc,
  kind: 'slides' | 'objects',
  targets: ReadonlySet<string>,
  ignoreFrom?: ReadonlySet<SlideId>,
): IncomingRefs {
  const out: IncomingRefs = new Map();
  if (!targets.size) return out;
  for (const [sid, slide] of Object.entries(doc.slides)) {
    if (ignoreFrom?.has(sid)) continue;
    for (const id of refsOf(slide)[kind]) {
      if (!targets.has(id)) continue;
      const list = out.get(id);
      if (list) list.push(sid);
      else out.set(id, [sid]);
    }
  }
  return out;
}

/**
 * Links de slides CARREGADOS para os slides `targets` (ex. antes de excluir). `ignoreFrom` tira
 * origens (os próprios slides que vão sair). Seções ainda não carregadas não entram: confira
 * `isFullyLoaded` antes de confiar numa contagem zero.
 */
export function incomingSlideRefs(
  doc: EditorDoc,
  targets: ReadonlySet<SlideId>,
  ignoreFrom?: ReadonlySet<SlideId>,
): IncomingRefs {
  return collect(doc, 'slides', targets, ignoreFrom);
}

/** Ações/listas de slides CARREGADOS que citam os objetos `targets` (mostrar/ocultar, setText…). */
export function incomingObjectRefs(doc: EditorDoc, targets: ReadonlySet<ObjectId>): IncomingRefs {
  return collect(doc, 'objects', targets);
}

/** Total de ocorrências num índice. */
export function countRefs(refs: IncomingRefs): number {
  let n = 0;
  for (const list of refs.values()) n += list.length;
  return n;
}

// ---------------------------------------------------------------------------
// Links relativos (`next`/`prev` explícitos — docs/EDITOR.md §8.7)
// ---------------------------------------------------------------------------

export type RelativeNav = 'next' | 'prev';

/** Um `next`/`prev` explícito de um slide (o avanço do toque — `advance.tapActions` — não conta). */
export interface RelativeLink {
  /** Posição entre os links relativos do slide, na ordem de `forEachAction` (identifica a ação). */
  readonly ordinal: number;
  readonly nav: RelativeNav;
  /** Onde está (`object.click`, `run.link.click`, `slide.onEnter`…). */
  readonly where: string;
  readonly objectId?: ObjectId;
  /**
   * Equivale ao AVANÇO DA FALA: `next` num slide "tocar em qualquer lugar" ou num botão
   * `advance-button` (o ▶ — SUB: 2.540, JANTAR: 756). O destino dele segue a ordem dos slides
   * como o toque, então mudar o destino não é surpresa (não entra no aviso).
   */
  readonly speech: boolean;
}

const relMemo = new WeakMap<Slide, readonly RelativeLink[]>();

/** Links relativos explícitos do slide (memoizado pela referência do slide congelado). */
export function relativeLinksOf(slide: Slide): readonly RelativeLink[] {
  const hit = relMemo.get(slide);
  if (hit) return hit;
  const out: RelativeLink[] = [];
  let tags: Map<ObjectId, readonly string[]> | null = null;
  // o ordinal conta TODA ação relativa (inclusive a do toque) na ordem de `forEachAction` — a
  // mesma que `fixRelativeLinks` percorre para achar a ação
  let seen = 0;
  forEachAction(slide, (a, site) => {
    if (a.do !== 'next' && a.do !== 'prev') return;
    const ordinal = seen++;
    if (site.where === 'advance.tap') return;
    if (!tags) {
      const m = new Map<ObjectId, readonly string[]>();
      forEachObject(slide.objects, (o) => m.set(o.id, o.tags ?? []));
      tags = m;
    }
    const button = site.objectId ? (tags.get(site.objectId) ?? []).includes('advance-button') : false;
    out.push({
      ordinal,
      nav: a.do,
      where: site.where,
      ...(site.objectId ? { objectId: site.objectId } : {}),
      speech: a.do === 'next' && (slide.advance.tapAnywhere === true || button),
    });
  });
  if (Object.isFrozen(slide)) relMemo.set(slide, out);
  return out;
}

/** Um link relativo cujo destino mudou. */
export interface RelativeLinkChange extends RelativeLink {
  readonly slide: SlideId;
  /** Destino ANTES (`null` = fim/início do capítulo). */
  readonly from: SlideId | null;
  /** Destino DEPOIS. */
  readonly to: SlideId | null;
  /** O destino novo é um slide criado pelo comando (Ctrl+M/Ctrl+D logo depois do slide). */
  readonly toNew: boolean;
  /**
   * "Fixar destino antigo" é possível: o destino antigo continua existindo E continua no MESMO
   * capítulo do link. Destino antigo que saiu do capítulo (seção ou slide levados para outro, ou
   * o próprio slide do link levado) vale como excluído: fixar criaria, sem o usuário perceber, um
   * `goto` para outro capítulo — e "antes: slide N" seria a posição noutro capítulo.
   */
  readonly fixable: boolean;
}

/**
 * `next`/`prev` explícitos cujo destino (`resolveSequential`) mudou entre `before` e `after` —
 * só nos capítulos cuja sequência mudou (ordem, ocultos, seções) e só em slides CARREGADOS que
 * já existiam (o slide criado agora não tinha destino "antigo"). Puro; barato depois do 1º
 * aquecimento (links por slide memoizados; índice de navegação memoizado por projeto).
 */
export function relativeLinkChanges(before: EditorDoc, after: EditorDoc): RelativeLinkChange[] {
  if (before.project.chapters === after.project.chapters) return [];
  const old = new Map(before.project.chapters.map((c) => [c.id, c] as const));
  const changed: ChapterId[] = [];
  for (const c of after.project.chapters) if (old.get(c.id)?.sections !== c.sections) changed.push(c.id);
  if (!changed.length) return [];
  const bi = docIndex(before.project);
  const ai = docIndex(after.project);
  const out: RelativeLinkChange[] = [];
  for (const chapter of changed) {
    for (const id of ai.chapterSlides.get(chapter) ?? []) {
      const s = after.slides[id];
      if (!s || !bi.location.has(id)) continue;
      const links = relativeLinksOf(s);
      if (!links.length) continue;
      for (const l of links) {
        const from = resolveSequential(bi, id, l.nav);
        const to = resolveSequential(ai, id, l.nav);
        if (from === to) continue;
        out.push({
          ...l,
          slide: id,
          from,
          to,
          toNew: to !== null && !bi.location.has(to),
          fixable: from !== null && ai.location.get(from)?.chapter === chapter,
        });
      }
    }
  }
  return out;
}

/** Link a converter em `goto` (argumento de `fixRelativeLinks`). */
export interface RelativeLinkFix {
  readonly slide: SlideId;
  readonly ordinal: number;
  readonly nav: RelativeNav;
  /** Destino fixo (o antigo). */
  readonly to: SlideId;
  /**
   * Onde a ação estava no aviso (`RelativeLink.where`) e o objeto dela (ausente = campo do
   * slide). Com `where`, o "Fixar" só converte a ação do ordinal se ela continua no MESMO lugar:
   * objetos reordenados ou duplicados depois do aviso mudam os ordinais, e outro link com o mesmo
   * `nav` não pode ser convertido no lugar do avisado.
   */
  readonly where?: string;
  readonly objectId?: ObjectId;
}

/** Aviso montado a partir das mudanças: texto pt-BR + os links que o "Fixar" converte. */
export interface RelativeLinkNotice {
  readonly text: string;
  readonly fixes: readonly RelativeLinkFix[];
}

const NAV_LABEL: Record<RelativeNav, string> = { next: 'Próximo slide', prev: 'Slide anterior' };

/**
 * O aviso que a barra mostra depois de um comando (docs/EDITOR.md §8.7): os links relativos que
 * passaram a levar a OUTRO slide e que dá para fixar — menos o avanço da fala (`speech`) e o
 * `next` que agora leva ao slide recém-criado logo depois (escrever uma fala nova não avisa).
 * `null` = nada a avisar.
 */
export function relativeLinkNotice(
  after: EditorDoc,
  changes: readonly RelativeLinkChange[],
): RelativeLinkNotice | null {
  const shown = changes.filter((c) => c.fixable && !(c.nav === 'next' && (c.speech || c.toNew)));
  if (!shown.length) return null;
  const count = (nav: RelativeNav): number => shown.filter((c) => c.nav === nav).length;
  const parts = (['prev', 'next'] as const)
    .filter((nav) => count(nav) > 0)
    .map((nav) => `${count(nav)} ${count(nav) === 1 ? 'link' : 'links'} "${NAV_LABEL[nav]}"`);
  const n = (id: SlideId | null): string => {
    const p = id ? placeOf(after.project, id) : null;
    return p ? `slide ${p.number}` : 'outro slide';
  };
  const one = shown.length === 1 ? (shown[0] as RelativeLinkChange) : null;
  const text = one
    ? `O link "${NAV_LABEL[one.nav]}" do ${n(one.slide)} agora leva ao ${n(one.to)} (antes: ${n(one.from)}).`
    : `${parts.join(' e ')} agora levam a outro slide.`;
  return {
    text,
    fixes: shown.map((c) => ({
      slide: c.slide,
      ordinal: c.ordinal,
      nav: c.nav,
      to: c.from as SlideId,
      where: c.where,
      ...(c.objectId !== undefined ? { objectId: c.objectId } : {}),
    })),
  };
}

/** Chaves de TOPO trocadas por `fixedRelativeLinks` (por objeto e no slide). */
export interface FixedRelativeLinks {
  /** Objeto → chaves de topo com as ações já convertidas (`on`, `text` para link de trecho, `control`). */
  readonly objects: ReadonlyMap<ObjectId, Readonly<Record<'on' | 'text' | 'control', unknown>>>;
  /** Campos do slide (`onEnter`, `onExit`, `input`, `module`, `challenge`) já convertidos. */
  readonly slide: Readonly<Record<string, unknown>>;
  /** Quantos links foram convertidos. */
  readonly count: number;
}

/** Campo de topo do SLIDE onde está uma ação, a partir do `where` de `forEachAction`. */
function slideKeyOf(where: string): string | null {
  if (where.startsWith('slide.input.')) return 'input';
  if (where === 'slide.onEnter') return 'onEnter';
  if (where === 'slide.onExit') return 'onExit';
  if (where.startsWith('module.')) return 'module';
  if (where.startsWith('challenge.')) return 'challenge';
  return null;
}

/** Chave de topo do OBJETO onde está uma ação. */
function objectKeyOf(where: string): 'on' | 'text' | 'control' | null {
  if (where === 'object.click' || where === 'object.hover') return 'on';
  if (where.startsWith('run.link.')) return 'text';
  if (where === 'control.submit') return 'control';
  return null;
}

/**
 * "Fixar destino antigo": converte os links relativos `fixes` (pelo ordinal de
 * `relativeLinksOf`, conferindo o `nav`) do slide VISTO em `goto` para o destino dado, mantendo
 * `when`/`note`. Devolve as chaves de TOPO novas (o comando grava por `patchObject` e nos
 * campos do slide — nada de mutar o documento aqui) ou `null` se nenhum link bateu.
 */
export function fixedRelativeLinks(slide: Slide, fixes: readonly RelativeLinkFix[]): FixedRelativeLinks | null {
  const wanted = new Map(fixes.filter((f) => f.slide === slide.id).map((f) => [f.ordinal, f] as const));
  if (!wanted.size) return null;
  const copy = JSON.parse(JSON.stringify(slide)) as Slide;
  const objectKeys = new Map<ObjectId, Set<'on' | 'text' | 'control'>>();
  const slideKeys = new Set<string>();
  let seen = 0;
  let count = 0;
  forEachAction(copy, (a, site) => {
    if (a.do !== 'next' && a.do !== 'prev') return;
    const fix = wanted.get(seen++);
    if (!fix || fix.nav !== a.do || site.where === 'advance.tap') return;
    // a ação do ordinal tem de ser a MESMA do aviso (lugar e objeto), não outra com o mesmo nav
    if (fix.where !== undefined && (fix.where !== site.where || fix.objectId !== site.objectId)) return;
    const objectKey = site.objectId ? objectKeyOf(site.where) : null;
    const slideKey = site.objectId ? null : slideKeyOf(site.where);
    if (!objectKey && !slideKey) return;
    const action = a as unknown as Record<string, unknown>;
    action['do'] = 'goto';
    action['slide'] = fix.to;
    count++;
    if (objectKey && site.objectId) {
      const keys = objectKeys.get(site.objectId) ?? new Set();
      keys.add(objectKey);
      objectKeys.set(site.objectId, keys);
    } else if (slideKey) slideKeys.add(slideKey);
  });
  if (!count) return null;
  const objects = new Map<ObjectId, Record<'on' | 'text' | 'control', unknown>>();
  forEachObject(copy.objects, (o) => {
    const keys = objectKeys.get(o.id);
    if (!keys) return;
    const rec = o as unknown as Record<string, unknown>;
    const out = {} as Record<'on' | 'text' | 'control', unknown>;
    for (const k of keys) out[k] = rec[k];
    objects.set(o.id, out);
  });
  const slidePatch: Record<string, unknown> = {};
  for (const k of slideKeys) slidePatch[k] = (copy as unknown as Record<string, unknown>)[k];
  return { objects, slide: slidePatch, count };
}

// ---------------------------------------------------------------------------
// Aquecimento em fatias ociosas
// ---------------------------------------------------------------------------

/** O que o agendador ocioso entrega (`IdleDeadline` do navegador ou equivalente). */
export interface IdleDeadlineLike {
  timeRemaining(): number;
}

/** Agenda `cb` num momento ocioso; devolve o "cancelar". */
export type IdleScheduler = (cb: (deadline: IdleDeadlineLike) => void) => () => void;

/** Agendador do navegador (`requestIdleCallback`), ou `null` fora dele (Node/testes: sem aquecimento). */
export function browserIdleScheduler(): IdleScheduler | null {
  const g = globalThis as {
    requestIdleCallback?: (cb: (d: IdleDeadlineLike) => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  const ric = g.requestIdleCallback;
  const cancel = g.cancelIdleCallback;
  if (typeof ric !== 'function' || typeof cancel !== 'function') return null;
  return (cb) => {
    const h = ric.call(globalThis, cb, { timeout: 2000 });
    return () => cancel.call(globalThis, h);
  };
}

/** Todos os slides carregados já têm o índice de referências e de links relativos. */
export function isRefsWarm(doc: EditorDoc): boolean {
  for (const s of Object.values(doc.slides)) if (!memo.has(s) || !relMemo.has(s)) return false;
  return true;
}

export interface RefsWarmer {
  /** O documento mudou (abertura, hidratação, comando): aquece o que faltar, em fatias. */
  touch(doc: EditorDoc | null): void;
  /** Para (fechar o projeto, descartar o store). */
  stop(): void;
  /** Fatias rodadas e slides aquecidos (medição). */
  readonly stats: { slices: number; warmed: number; lastDoneMs: number | null };
}

/**
 * Aquece `refsOf`/`relativeLinksOf` dos slides do documento em fatias ociosas (no máximo
 * `sliceMs` por fatia, ou até o navegador pedir de volta): o 1º índice do SUB inteiro, que a
 * 1ª exclusão com links pagaria de uma vez, fica pronto em segundo plano depois da abertura.
 * Documento novo no meio = recomeça (os slides já aquecidos custam um `WeakMap.has`).
 */
export function createRefsWarmer(
  schedule: IdleScheduler,
  opts: { sliceMs?: number; now?: () => number } = {},
): RefsWarmer {
  const sliceMs = opts.sliceMs ?? 8;
  const now = opts.now ?? (() => performance.now());
  let doc: EditorDoc | null = null;
  let queue: Slide[] = [];
  let cursor = 0;
  let cancel: (() => void) | null = null;
  let started = 0;
  const stats = { slices: 0, warmed: 0, lastDoneMs: null as number | null };

  const run = (deadline: IdleDeadlineLike): void => {
    cancel = null;
    stats.slices++;
    const t0 = now();
    while (cursor < queue.length) {
      const s = queue[cursor++] as Slide;
      if (!memo.has(s) || !relMemo.has(s)) {
        refsOf(s);
        relativeLinksOf(s);
        stats.warmed++;
      }
      if ((cursor & 15) === 0 && (now() - t0 >= sliceMs || deadline.timeRemaining() <= 1)) break;
    }
    if (cursor < queue.length) cancel = schedule(run);
    else stats.lastDoneMs = now() - started;
  };

  return {
    stats,
    touch(next) {
      if (next === doc) return;
      doc = next;
      cancel?.();
      cancel = null;
      queue = next ? Object.values(next.slides) : [];
      cursor = 0;
      started = now();
      if (queue.length) cancel = schedule(run);
    },
    stop() {
      cancel?.();
      cancel = null;
      doc = null;
      queue = [];
    },
  };
}
