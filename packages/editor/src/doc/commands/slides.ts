/**
 * Comandos de SLIDE (faixa de miniaturas, Página Inicial › Slides, Transições › Ocultar Slide).
 * Invariantes mantidas: as cópias da seção (`Section.hidden` = slides ocultos; F6, `Section.conditional` = os
 * `showWhen`) em dia (`syncSectionCopiesAt`); um capítulo nunca fica sem slides; as referências de PROJETO
 * (`start`, `pauseSlide`, F6 `hud.slide` e as Regras do Capítulo — `forEachProjectReference`) sempre apontam para
 * slides existentes; o slide do HUD não é duplicado nem movido (`refuseHudSlides`); apagar grava
 * `project.redirects.slides` (saves antigos continuam abrindo — FORMATO §10.4).
 *
 * Desempenho (SUB, 2.473 slides; 1.000 selecionados): os lugares vêm do documento ORIGINAL
 * (`placeOf`, memoizado) e não do rascunho (procurar no rascunho atravessa os proxies do Immer
 * a cada slide); listas de seção são TROCADAS por inteiro (`sec.slides = …`) — `splice` num
 * array do rascunho gera um patch por índice deslocado.
 */
import { current, isDraft, original, type Draft } from 'immer';
import {
  emptySlide,
  forEachProjectReference,
  forEachReference,
  hasF5Fields,
  remapIds,
  remapProjectIds,
  resolveSequential,
  syncSectionCopies,
  unlinkSlide,
  type ChapterId,
  type IdReference,
  type Project,
  type SectionId,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { CommandError, defineCommand, type ApplyContext, type ContractSamples } from '../command.ts';
import { HUD_SLIDE_LOCKED, hudAmong } from '../f6.ts';
import { newObjectId, newSlideId } from '../ids.ts';
import { docIndex, isFullyLoaded, placeOf, sectionKey, type EditorDoc, type SlidePlace } from '../model.ts';
import { fixedRelativeLinks, refsOf, type RelativeLinkFix } from '../refs.ts';
import type { Selection } from '../selection.ts';
import { patchObject, rawSlide, viewSlide, walkObjects, type ObjectPatch } from '../slide-view.ts';
import {
  checkPageCopies,
  duplicateInPage,
  familyCopies,
  promoteBases,
  promotionPlan,
  rechainMoved,
  usesF5,
  type PromotionStep,
} from './link.ts';
import { dropObjectRedirects } from './objects.ts';
import { retargetSlideIdsInDoc, slideIdsCitedBy } from './visited-refs.ts';

type DraftDoc = Draft<EditorDoc>;
type DraftSection = Project['chapters'][number]['sections'][number];

/** O documento ANTES do comando (imutável: `placeOf` memoizado vale para ele). */
function baseOf(draft: DraftDoc): EditorDoc {
  return (isDraft(draft) ? original(draft) : draft) as EditorDoc;
}

export function sectionAt(draft: DraftDoc, ci: number, si: number): DraftSection {
  const sec = draft.project.chapters[ci]?.sections[si];
  if (!sec) throw new CommandError('Seção inexistente.');
  return sec as DraftSection;
}

/**
 * Recalcula as CÓPIAS da seção a partir dos slides — `Section.hidden` (ocultos) E, F6, `Section.conditional` (os
 * "Mostrar na sequência só quando…") — pela norma do formato (`syncSectionCopies`: só grava o que mudou, nada de
 * patch à toa; slide ainda não lido mantém a cópia dele). Todo comando que muda a lista de slides de uma seção, o
 * `hidden` ou o `showWhen` de um slide chama isto (PLANO_F6 L01: era o `syncHidden`, que não via o `conditional`).
 */
export function syncSectionCopiesAt(draft: DraftDoc, ci: number, si: number): void {
  syncSectionCopies(sectionAt(draft, ci, si), (id) => draft.slides[id]);
}

/**
 * Recusa o gesto se algum dos slides é o HUD de um capítulo (F6 — Ctrl+D, mover para outro capítulo, recortar):
 * o HUD fica no lugar; editar é pelo Jogo › HUD do Capítulo. Excluir é permitido (limpa o `Chapter.hud` na mesma
 * entrada, com aviso — `deleteSlides`).
 */
export function refuseHudSlides(base: EditorDoc, ids: Iterable<SlideId>): void {
  if (hudAmong(base.project, ids)) throw new CommandError(HUD_SLIDE_LOCKED);
}

function requireSection(draft: DraftDoc, chapter: ChapterId, section: SectionId): { ci: number; si: number } {
  const ci = draft.project.chapters.findIndex((c) => c.id === chapter);
  const si = ci >= 0 ? (draft.project.chapters[ci]?.sections.findIndex((s) => s.id === section) ?? -1) : -1;
  if (ci < 0 || si < 0) throw new CommandError(`A seção ${chapter}/${section} não existe.`);
  if (!draft.loaded[sectionKey(chapter, section)]) {
    throw new CommandError('Esta seção ainda está carregando. Tente de novo em instantes.');
  }
  return { ci, si };
}

/**
 * Lugar de um slide no documento ORIGINAL + exige a seção carregada. Só vale ANTES de o comando
 * mexer na estrutura do projeto (todos os comandos daqui leem os lugares primeiro).
 */
export function placeOrThrow(base: EditorDoc, id: SlideId): SlidePlace {
  const place = placeOf(base.project, id);
  if (!place) throw new CommandError(`O slide ${id} não existe.`);
  if (!base.loaded[sectionKey(place.chapter, place.section)] || !base.slides[id]) {
    throw new CommandError('Esta seção ainda está carregando. Tente de novo em instantes.');
  }
  return place;
}

/** IDs existentes, sem repetidos, na ordem do documento. */
function inDocumentOrder(base: EditorDoc, ids: readonly SlideId[]): SlideId[] {
  const found = ids.flatMap((id) => {
    const p = placeOf(base.project, id);
    return p ? [{ id, ci: p.ci, number: p.number }] : [];
  });
  found.sort((a, b) => a.ci - b.ci || a.number - b.number);
  return [...new Set(found.map((p) => p.id))];
}

function chapterSlides(base: EditorDoc, ci: number): SlideId[] {
  return base.project.chapters[ci]?.sections.flatMap((s) => s.slides) ?? [];
}

/** Seções (`ci`, `si`) tocadas por uma lista de lugares, sem repetir. */
function bySection(places: readonly SlidePlace[]): Map<string, { ci: number; si: number }> {
  const out = new Map<string, { ci: number; si: number }>();
  for (const p of places) out.set(`${p.ci}:${p.si}`, { ci: p.ci, si: p.si });
  return out;
}

/** Tipos que um slide novo herda do de referência (`system`/`minigame` não: tiram o autosave). */
const INHERITED_KINDS: ReadonlySet<NonNullable<Slide['kind']>> = new Set(['dialogue', 'exploration', 'cutscene']);

// ---------------------------------------------------------------------------
// Novo Slide (Ctrl+M)
// ---------------------------------------------------------------------------

export interface NewSlideArgs {
  /** Inserir depois deste slide (padrão: o slide ativo). */
  after?: SlideId;
  /** Ou no início desta seção (quando não há `after`). */
  section?: { chapter: ChapterId; section: SectionId };
}

/**
 * Slide em branco depois do ativo, que HERDA do slide de referência (como o PowerPoint herda o
 * layout): o FUNDO (em VN o cenário quase sempre continua), a MÚSICA explícita (`bgm`: um slide
 * inserido no meio de uma zona de música toca a mesma música por qualquer caminho — FORMATO
 * §5.4), o modo de avanço (`tapAnywhere`: fala gera fala; hub/quiosque gera quiosque) e o `kind`
 * informativo (menos `system`/`minigame`). NÃO herda `afterMs`/`tapActions` (são do QTE/botão
 * daquele slide), transição, animações, ações nem objetos. Sem slide de referência (início de
 * uma seção): fundo branco e "Ao tocar em qualquer lugar" (fala, o caso mais comum num jogo
 * novo). Objetos com ação num slide de fala: docs/EDITOR.md §11.3 (`ui` no mesmo comando).
 */
export const newSlide = defineCommand<NewSlideArgs>({
  id: 'slide.new',
  label: 'Novo Slide',
  apply(draft, args, ctx) {
    const base = baseOf(draft);
    const after = args.after ?? ctx.selection.slide ?? undefined;
    let ci: number;
    let si: number;
    let index: number;
    const slide: Slide = {
      ...emptySlide('' as SlideId),
      background: { type: 'solid', color: '#FFFFFF' },
      advance: { onClick: false, tapAnywhere: true },
    };
    if (after) {
      const place = placeOrThrow(base, after);
      ({ ci, si } = place);
      index = place.index + 1;
      // o fundo como ele APARECE (num vinculado o cru tem só o marcador `none` da herança)
      const ref = (viewSlide(base, after) ?? base.slides[after]) as Slide;
      slide.background = ref.background;
      slide.advance = ref.advance.tapAnywhere ? { onClick: false, tapAnywhere: true } : { onClick: false };
      if (ref.bgm !== undefined) slide.bgm = ref.bgm;
      if (ref.kind && INHERITED_KINDS.has(ref.kind)) slide.kind = ref.kind;
    } else if (args.section) {
      ({ ci, si } = requireSection(draft, args.section.chapter, args.section.section));
      index = 0;
    } else {
      throw new CommandError('Escolha onde inserir o slide.');
    }
    const chapter = draft.project.chapters[ci]?.id as ChapterId;
    slide.id = newSlideId(chapter, () => ctx.newUlid());
    draft.slides[slide.id] = slide;
    const sec = sectionAt(draft, ci, si);
    sec.slides = [...sec.slides.slice(0, index), slide.id, ...sec.slides.slice(index)];
    return { slide: slide.id, slides: [slide.id], objects: [] };
  },
});

// ---------------------------------------------------------------------------
// Duplicar Slide (Ctrl+D)
// ---------------------------------------------------------------------------

export interface DuplicateSlidesArgs {
  /** Padrão: os slides selecionados. */
  ids?: readonly SlideId[];
  /**
   * Onde pôr as cópias (inclusive em OUTRO capítulo — colar/duplicar entre capítulos): posição
   * na seção de destino. Padrão: logo depois do último slide copiado.
   */
  to?: { chapter: ChapterId; section: SectionId; index: number };
  /**
   * F5 — falas VINCULADAS coladas em OUTRO capítulo com a base fora dele (a interface pergunta):
   * `withBase` = trazer a base (e as de cima) junto; `freeze` = congelar as cópias. Ausente = continuam
   * vinculadas à base do outro capítulo (com aviso).
   */
  linked?: 'withBase' | 'freeze';
}

/**
 * Cópias (IDs novos com o prefixo do capítulo de DESTINO — onde nasceram), na ordem, logo depois do
 * ÚLTIMO slide selecionado (como o PowerPoint) ou em `to`. Links das cópias para outros slides continuam
 * iguais (IDs são opacos); `next`/`prev` passam a valer a partir do lugar novo. F5: a cópia de uma fala
 * vinculada é IRMÃ (continua vinculada à mesma base — "Duplicar fala"); copiar a base junto com as falas
 * = UM mapa para a família (as cópias herdam da cópia da base). Cópia congelada: `link.duplicatePlain`.
 */
export const duplicateSlides = defineCommand<DuplicateSlidesArgs>({
  id: 'slide.duplicate',
  label: (a) => ((a.ids?.length ?? 1) > 1 ? 'Duplicar Slides' : 'Duplicar Slide'),
  apply(draft, args, ctx) {
    const base = baseOf(draft);
    const ids = inDocumentOrder(base, args.ids ?? ctx.selection.slides);
    if (!ids.length) throw new CommandError('Selecione um slide para duplicar.');
    // F6: o slide do HUD do capítulo não é copiado (a cópia seria um slide comum com o placar desenhado)
    refuseHudSlides(base, ids);
    const places = ids.map((id) => placeOrThrow(base, id));
    const last = places[places.length - 1] as SlidePlace;
    let ci = last.ci;
    let si = last.si;
    let at = last.index + 1;
    if (args.to) {
      ({ ci, si } = requireSection(draft, args.to.chapter, args.to.section));
      at = Math.max(0, Math.min(args.to.index, sectionAt(draft, ci, si).slides.length));
    }
    const chapter = draft.project.chapters[ci]?.id as ChapterId;
    // F5: uma fala do MEIO de uma página NVL/chat duplicada sozinha continua a página (a cópia herda do
    // original e a seguinte passa a herdar da cópia — `duplicateInPage`)
    if (ids.length === 1 && !args.to) {
      const id = duplicateInPage(draft, ctx, ids[0] as SlideId);
      if (id) {
        syncSectionCopiesAt(draft, ci, si);
        return { slide: id, slides: [id], objects: [] };
      }
    }
    // F5: cópias com UM mapa para a família (a cópia de uma fala aponta para a cópia da base, se a base
    // também foi copiada); uma fala vinculada copiada sozinha continua irmã da MESMA base ("Duplicar fala")
    let source = ids.map((id) => base.slides[id] as Slide);
    const across = args.to !== undefined && places.some((p) => p.ci !== ci);
    if (across && args.linked === 'withBase') source = withBases(base, source, ci);
    const copies = familyCopies(
      source,
      () => newSlideId(chapter, () => ctx.newUlid()),
      () => ctx.newUlid(),
    );
    // (várias de uma vez, ou uma levada para outro lugar: a página não pode pular slides)
    if (usesF5(base) && !across && (copies.length > 1 || args.to)) {
      checkPageCopies(base, copies, sectionAt(draft, ci, si).slides[at - 1]);
    }
    for (const c of copies) draft.slides[c.id] = c;
    const sec = sectionAt(draft, ci, si);
    sec.slides = [...sec.slides.slice(0, at), ...copies.map((c) => c.id), ...sec.slides.slice(at)];
    syncSectionCopiesAt(draft, ci, si);
    if (across) crossChapterLinks(draft, ctx, base, copies, ci, args.linked);
    const ids2 = copies.map((c) => c.id);
    return { slide: ids2[0] ?? null, slides: ids2, objects: [] };
  },
});

/** Acrescenta (antes) as bases da cadeia que não estão no capítulo de destino nem na lista. */
function withBases(base: EditorDoc, slides: readonly Slide[], ci: number): Slide[] {
  const have = new Set(slides.map((s) => s.id));
  const extra: Slide[] = [];
  for (const s of slides) {
    for (let from = s.inherits?.from, n = 0; from !== undefined && n <= 70; n++) {
      if (have.has(from)) break;
      const p = placeOf(base.project, from);
      const b = base.slides[from];
      if (!b || (p && p.ci === ci)) break;
      have.add(from);
      extra.unshift(b);
      from = b.inherits?.from;
    }
  }
  return [...extra, ...slides];
}

/**
 * Cópias vinculadas em OUTRO capítulo com a base fora dele: o "Baixar capítulo" do player não teria a
 * base. `freeze` = congela as cópias (`unlinkSlide`); sem escolha = ficam vinculadas e a barra avisa
 * (a interface pergunta "trazer a base junto / congelar" antes — `linked`).
 */
function crossChapterLinks(
  draft: Draft<EditorDoc>,
  ctx: ApplyContext,
  base: EditorDoc,
  copies: readonly Slide[],
  ci: number,
  linked: DuplicateSlidesArgs['linked'],
): void {
  const mine = new Set(copies.map((c) => c.id));
  const outside = copies.filter((c) => {
    const from = c.inherits?.from;
    if (from === undefined || mine.has(from)) return false;
    return placeOf(base.project, from)?.ci !== ci;
  });
  if (!outside.length) return;
  if (linked === 'freeze') {
    for (const c of outside) freezeCopy(draft, ctx, c.id);
    return;
  }
  ctx.warn(
    `${outside.length === 1 ? '1 fala colada continua vinculada' : `${outside.length} falas coladas continuam vinculadas`} a uma base de OUTRO capítulo (o capítulo baixado no celular precisaria dela): traga a base junto ou congele (Desvincular).`,
  );
}

/** Congela uma cópia nova (sem dependentes) no rascunho. */
function freezeCopy(draft: Draft<EditorDoc>, ctx: ApplyContext, id: SlideId): void {
  const lookup = (s: SlideId): Slide | undefined => {
    const d = draft.slides[s];
    return d === undefined ? undefined : ((isDraft(d) ? current(d) : d) as Slide);
  };
  const res = unlinkSlide(baseOf(draft).project, id, lookup, {
    mode: 'all',
    dependents: [],
    newObjectId: () => newObjectId(id, () => ctx.newUlid()),
  });
  draft.slides[id] = res.slide;
}

// ---------------------------------------------------------------------------
// Excluir Slide (Delete na faixa de miniaturas)
// ---------------------------------------------------------------------------

export interface DeleteSlidesArgs {
  /** Padrão: os slides selecionados. */
  ids?: readonly SlideId[];
  /**
   * Links de OUTROS slides para os apagados: `keep` (padrão do COMANDO; ficam quebrados — aviso
   * no Verificar, não bloqueiam a gravação) ou `retarget` (passam a apontar para o slide que
   * ficou no lugar). A INTERFACE usa `retarget` quando há links (docs/EDITOR.md §8.7).
   */
  references?: 'keep' | 'retarget';
  /**
   * Slides que NUNCA foram gravados nem publicados (criados nesta sessão — a interface calcula
   * pelo documento gravado; E13: pelo manifesto publicado): nenhum save pode apontar para eles,
   * então NÃO ganham `redirects.slides` (ciclos de Ctrl+M + Delete não enchem o project.json).
   */
  unsaved?: readonly SlideId[];
  /**
   * "Redirecionar para…" (SlidePicker do E04): links (com `references: 'retarget'`) e saves dos
   * excluídos passam a levar a ESTE slide em vez do que ficou no lugar.
   */
  retargetTo?: SlideId;
  /**
   * F5 — base excluída com dependentes que FICAM → herdeiro escolhido (um dependente direto). Ausente =
   * `promotionPlan` escolhe (o 1º na faixa que não remove nada). A interface mostra antes o que volta
   * oculto no herdeiro (`promotionPreview`) e deixa trocar ou cancelar.
   */
  heirs?: Readonly<Record<SlideId, SlideId>>;
}

/** O 1º slide que sobrou numa direção: visível; senão qualquer um (oculto). */
function survivorFrom(
  list: readonly SlideId[],
  pos: number,
  step: 1 | -1,
  gone: ReadonlySet<SlideId>,
  hidden: (s: SlideId) => boolean,
): { visible?: SlideId; any?: SlideId } {
  let any: SlideId | undefined;
  for (let i = pos + step; i >= 0 && i < list.length; i += step) {
    const s = list[i] as SlideId;
    if (gone.has(s)) continue;
    if (!hidden(s)) return { visible: s, any: any ?? s };
    any ??= s;
  }
  return any ? { any } : {};
}

/**
 * Slide que fica no lugar de `id` no capítulo (lista `list`), sem os apagados: o seguinte
 * VISÍVEL; senão o anterior visível; senão qualquer um que sobrou (o save não deve cair num
 * slide oculto — minigame, game over — se houver outro).
 */
function replacementOf(
  list: readonly SlideId[],
  id: SlideId,
  gone: ReadonlySet<SlideId>,
  hidden: (s: SlideId) => boolean,
): SlideId | undefined {
  const pos = list.indexOf(id);
  const after = survivorFrom(list, pos, 1, gone, hidden);
  const before = survivorFrom(list, pos, -1, gone, hidden);
  return after.visible ?? before.visible ?? after.any ?? before.any;
}

/** Alternativa ANTERIOR (visível, senão qualquer) — para um link não apontar para o próprio slide. */
function previousOf(
  list: readonly SlideId[],
  id: SlideId,
  gone: ReadonlySet<SlideId>,
  hidden: (s: SlideId) => boolean,
): SlideId | undefined {
  const before = survivorFrom(list, list.indexOf(id), -1, gone, hidden);
  return before.visible ?? before.any;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** O que a exclusão decide ANTES de mexer no documento (o comando e `deleteLinkPlan` usam o mesmo). */
interface DeletePlan {
  readonly ids: readonly SlideId[];
  readonly gone: ReadonlySet<SlideId>;
  readonly places: readonly SlidePlace[];
  /** Excluído → para onde vão links e saves: o destino escolhido, senão o slide que ficou no lugar. */
  readonly replacement: ReadonlyMap<SlideId, SlideId>;
  /** Excluído → o slide que ficou no lugar NO PRÓPRIO capítulo (início, Pausa e a seleção ficam nele). */
  readonly inChapter: ReadonlyMap<SlideId, SlideId>;
  readonly lists: ReadonlyMap<number, readonly SlideId[]>;
  readonly hidden: (s: SlideId) => boolean;
  readonly chosen: SlideId | undefined;
  /** F5: bases que saem com dependentes que ficam → o herdeiro toma o lugar (links e saves vão a ele). */
  readonly promotions: readonly PromotionStep[];
}

function planDelete(
  base: EditorDoc,
  requested: readonly SlideId[],
  chosen: SlideId | undefined,
  heirs?: Readonly<Record<SlideId, SlideId>>,
): DeletePlan {
  const ids = inDocumentOrder(base, requested);
  if (!ids.length) throw new CommandError('Selecione um slide para excluir.');
  const gone = new Set(ids);
  const places = ids.map((id) => placeOrThrow(base, id));
  const replacement = new Map<SlideId, SlideId>();
  const inChapter = new Map<SlideId, SlideId>();
  const lists = new Map<number, SlideId[]>();
  const hidden = (s: SlideId): boolean => base.slides[s]?.hidden === true;
  if (chosen !== undefined) {
    if (!placeOf(base.project, chosen)) throw new CommandError(`O slide ${chosen} não existe.`);
    if (gone.has(chosen)) throw new CommandError('O destino escolhido também vai ser excluído.');
  }
  for (const [k, id] of ids.entries()) {
    const { ci } = places[k] as SlidePlace;
    let list = lists.get(ci);
    if (!list) lists.set(ci, (list = chapterSlides(base, ci)));
    const next = replacementOf(list, id, gone, hidden);
    if (!next) throw new CommandError('Um capítulo precisa ter pelo menos um slide.');
    inChapter.set(id, next);
    replacement.set(id, chosen ?? next);
  }
  // F5: a base que sai é substituída pelo HERDEIRO (mesmos objetos; um save que estava nela abre nele)
  const promotions = promotionPlan(base, ids, heirs);
  for (const st of promotions) {
    replacement.set(st.base, chosen ?? st.heir);
    if (placeOf(base.project, st.heir)?.ci === placeOf(base.project, st.base)?.ci) inChapter.set(st.base, st.heir);
  }
  return { ids, gone, places, replacement, inChapter, lists, hidden, chosen, promotions };
}

/**
 * Para onde vão os links de OUTROS slides para os excluídos (`deleteLinkPlan`; o comando usa o
 * MESMO cálculo). Contagens em ocorrências de referência — as de `countRefs(incomingSlideRefs(…))`.
 */
export interface DeleteLinkPlan {
  /** Links de outros slides para os excluídos. */
  readonly total: number;
  /**
   * Destino → quantos links passam a levar a ele: o escolhido (ou o slide que ficou no lugar) e,
   * para os do próprio slide que ficou no lugar, o ANTERIOR (`toPrevious`). Os quebrados não entram.
   */
  readonly byTarget: ReadonlyMap<SlideId, number>;
  /** Dos acima: os do slide que ficou no lugar, que foram ao ANTERIOR (senão apontariam para ele mesmo). */
  readonly toPrevious: number;
  /** Dos acima: os do próprio destino escolhido, que passam a levar a ele mesmo. */
  readonly toSelf: number;
  /** Ficam quebrados (o único slide que sobrou é o de origem). */
  readonly broken: number;
  /**
   * W17 (codigo-01): slides que FICAM com "visitou o slide…" (`visited("excluído")`) — a interface corrige junto com
   * os links (`references: 'retarget'`) mesmo sem link nenhum.
   */
  readonly cites?: number;
}

interface LinkRemap extends DeleteLinkPlan {
  /** Slide de origem → (excluído → destino). */
  readonly remaps: ReadonlyMap<SlideId, ReadonlyMap<string, string>>;
}

const linkMemo = new WeakMap<Slide, SlideId[]>();

/**
 * Os slides que `s` cita como LINK (navegação, ações, capa…). A herança (`inherits.from`) NÃO é link: quem
 * cuida dela ao excluir é a promoção da herdeira (`promoteBases`) — contá-la como link dizia "1 link… passou
 * a levar ao slide anterior" e somava as falas de uma base aos links redirecionados.
 */
function linkTargetsOf(s: Slide): readonly SlideId[] {
  if (!hasF5Fields(s)) return refsOf(s).slides;
  let out = linkMemo.get(s);
  if (!out) {
    const found: SlideId[] = [];
    forEachReference(s, (ref) => {
      if (!ref.definition && ref.kind === 'slide' && ref.where !== 'inherits.from') found.push(ref.id);
    });
    out = found;
    if (Object.isFrozen(s)) linkMemo.set(s, out);
  }
  return out;
}

/** Links de outros slides para os excluídos (documento original + índice memoizado por slide). */
function planLinks(base: EditorDoc, plan: DeletePlan): LinkRemap {
  const { gone, replacement, lists, hidden, chosen } = plan;
  const remaps = new Map<SlideId, ReadonlyMap<string, string>>();
  const byTarget = new Map<SlideId, number>();
  const add = (to: SlideId, n: number): void => void byTarget.set(to, (byTarget.get(to) ?? 0) + n);
  let total = 0;
  let toPrevious = 0;
  let broken = 0;
  let toSelf = 0;
  for (const [sid, s] of Object.entries(base.slides)) {
    if (gone.has(sid)) continue;
    const targets = linkTargetsOf(s).filter((r) => replacement.has(r));
    if (!targets.length) continue;
    total += targets.length;
    const map = new Map<string, string>();
    for (const r of new Set(targets)) {
      const n = targets.filter((x) => x === r).length;
      const to = replacement.get(r) as SlideId;
      // destino ESCOLHIDO pelo usuário: vale mesmo para links do próprio destino (com aviso)
      if (to !== sid || chosen !== undefined) {
        map.set(r, to);
        add(to, n);
        if (to === sid) toSelf += n;
        continue;
      }
      // o substituto é o PRÓPRIO slide de origem ("voltar" do slide seguinte): um link que
      // levava a outro slide viraria um laço — usa o anterior; sem anterior, fica quebrado
      const list = lists.get((placeOf(base.project, r) as SlidePlace).ci) as readonly SlideId[];
      const alt = previousOf(list, r, gone, hidden);
      if (alt && alt !== sid) {
        map.set(r, alt);
        add(alt, n);
        toPrevious += n;
      } else broken += n;
    }
    if (map.size) remaps.set(sid, map);
  }
  // F6: as Regras do Capítulo (`Chapter.watches`) também levam a slides — vão ao MESMO destino
  for (const r of projectRefsTo(base.project, replacement))
    if (r.where.startsWith('chapter.watch:')) {
      total++;
      add(replacement.get(r.id) as SlideId, 1);
    }
  return { total, byTarget, toPrevious, toSelf, broken, remaps };
}

/**
 * Referências de PROJETO (`forEachProjectReference` do formato: início, capa, Pausa, HUD, Regras do Capítulo,
 * destinos de `redirects`) a slides de `ids` — os DEFINIDOS não contam. Lista vazia na maioria dos projetos.
 */
export function projectRefsTo(
  project: Project,
  ids: ReadonlySet<SlideId> | ReadonlyMap<SlideId, unknown>,
): IdReference[] {
  const out: IdReference[] = [];
  if (!ids.size) return out;
  forEachProjectReference(project, (ref) => {
    if (ref.kind === 'slide' && !ref.definition && ids.has(ref.id)) out.push(ref);
  });
  return out;
}

/**
 * Para onde `deleteSlides` (com `references: 'retarget'` ou `retargetTo`) levaria os links de
 * outros slides para `ids` — para a interface dizer "N links agora levam ao slide X" com os números
 * do PRÓPRIO comando (os do slide seguinte que vão ao anterior não entram no X). Puro; `null` = o
 * comando recusaria (slide inexistente, capítulo vazio, projeto carregando).
 */
export function deleteLinkPlan(
  doc: EditorDoc,
  args: { ids: readonly SlideId[]; retargetTo?: SlideId },
): DeleteLinkPlan | null {
  if (!isFullyLoaded(doc)) return null;
  try {
    const plan = planDelete(doc, args.ids, args.retargetTo);
    const { total, byTarget, toPrevious, toSelf, broken } = planLinks(doc, plan);
    const cites = citingSlides(doc, plan.gone);
    return { total, byTarget, toPrevious, toSelf, broken, ...(cites ? { cites } : {}) };
  } catch (e) {
    if (e instanceof CommandError) return null;
    throw e;
  }
}

/** Quantos slides que FICAM (e o projeto) escrevem `visited("…")` de um dos excluídos. */
function citingSlides(doc: EditorDoc, gone: ReadonlySet<SlideId>): number {
  let n = 0;
  for (const [id, s] of Object.entries(doc.slides)) {
    if (gone.has(id)) continue;
    for (const x of slideIdsCitedBy(s)) {
      if (gone.has(x)) {
        n++;
        break;
      }
    }
  }
  return n;
}

/**
 * Apaga slides. O slide que fica no lugar (`replacementOf`) vira o REDIRECIONAMENTO do apagado
 * (`project.redirects.slides`): saves, `start` e checkpoints que apontavam para ele continuam
 * abrindo (menos os `unsaved`, que nenhum save conhece). Recusa esvaziar um capítulo. Avisa
 * (`ctx.warn`) quando a tela de Pausa do capítulo sai e quando um link não pôde ser redirecionado.
 */
export const deleteSlides = defineCommand<DeleteSlidesArgs>({
  id: 'slide.delete',
  label: (a) => ((a.ids?.length ?? 1) > 1 ? 'Excluir Slides' : 'Excluir Slide'),
  apply(draft, args, ctx) {
    const base = baseOf(draft);
    const plan = planDelete(base, args.ids ?? ctx.selection.slides, args.retargetTo, args.heirs);
    const { ids, gone, places, replacement, inChapter } = plan;
    // F5: os dependentes que ficam continuam com o MESMO palco (o herdeiro toma o lugar da base)
    if (plan.promotions.length) {
      if (!isFullyLoaded(base))
        throw new CommandError('Espere o projeto terminar de carregar para excluir uma base de falas.');
      promoteBases(draft, ctx, plan.promotions);
    }
    // links de outros slides
    if (args.references === 'retarget' || plan.chosen !== undefined) {
      if (!isFullyLoaded(base)) {
        throw new CommandError('Espere o projeto terminar de carregar para corrigir os links.');
      }
      const { remaps, toPrevious, toSelf, broken } = planLinks(base, plan);
      // sobre o slide ATUAL do rascunho (a promoção de uma base pode ter mexido nele)
      for (const [sid, map] of remaps) {
        const d = draft.slides[sid];
        draft.slides[sid] = remapIds((isDraft(d) ? current(d) : d) as Slide, { slides: map });
      }
      // W17 (codigo-01): "visitou o slide…" (`visited("excluído")`) vai ao MESMO destino dos links e dos saves —
      // antes a condição ficava citando o excluído e nunca valia (o hub travava), sem aviso
      const cites = new Map<SlideId, SlideId | null>();
      for (const id of gone) {
        const to = replacement.get(id);
        cites.set(id, to !== undefined && !gone.has(to) ? to : null);
      }
      const v = retargetSlideIdsInDoc(draft, base, cites, gone);
      if (v.changed)
        ctx.info(
          `${plural(v.changed, 'condição "visitou o slide" passou', 'condições "visitou o slide" passaram')} a olhar o slide que ficou no lugar do excluído (como os saves; Ctrl+Z desfaz).`,
        );
      if (v.broken)
        ctx.warn(
          `${plural(v.broken, 'condição "visitou o slide" cita', 'condições "visitou o slide" citam')} o slide excluído e nunca ${v.broken === 1 ? 'vai' : 'vão'} valer: escolha outro slide nela (Verificar Jogo; Ctrl+Z desfaz).`,
        );
      if (toPrevious) {
        ctx.warn(
          `${plural(toPrevious, 'link', 'links')} do slide seguinte ao excluído ${toPrevious === 1 ? 'passou' : 'passaram'} a levar ao slide ANTERIOR (senão ${toPrevious === 1 ? 'apontaria' : 'apontariam'} para o próprio slide).`,
        );
      }
      if (toSelf) {
        ctx.warn(
          `${plural(toSelf, 'link do slide escolhido passou', 'links do slide escolhido passaram')} a levar a ele mesmo (Ctrl+Z desfaz).`,
        );
      }
      if (broken) {
        ctx.warn(
          `${plural(broken, 'link ficou quebrado', 'links ficaram quebrados')}: o único slide que sobrou é o de origem (Verificar Jogo mostra; Ctrl+Z desfaz).`,
        );
      }
    } else {
      // links mantidos (o padrão do comando): "visitou o slide…" do excluído nunca vai valer — avisa
      const n = citingSlides(base, gone);
      if (n)
        ctx.warn(
          `${plural(n, 'slide tem', 'slides têm')} "visitou o slide…" do slide excluído: a condição nunca vai valer (Verificar Jogo; Ctrl+Z desfaz).`,
        );
    }
    const sections = bySection(places);
    for (const { ci, si } of sections.values()) {
      const sec = sectionAt(draft, ci, si);
      sec.slides = sec.slides.filter((id) => !gone.has(id));
    }
    for (const id of ids) delete draft.slides[id];
    for (const { ci, si } of sections.values()) syncSectionCopiesAt(draft, ci, si);
    const p = draft.project;
    const swap = (id: SlideId): SlideId => replacement.get(id) ?? id;
    const local = (id: SlideId): SlideId => inChapter.get(id) ?? id;
    // --- referências de PROJETO aos excluídos, pelo percurso do formato (F6: `forEachProjectReference` — início,
    // capa, Pausa, HUD, Regras do Capítulo e destinos de `redirects`); cada uma com a SUA regra
    const hits = projectRefsTo(base.project, gone);
    // (a capa por último: os avisos saem na ordem de antes — Pausa, depois capa)
    const order = (r: IdReference): number => (r.where === 'project.cover.slide' ? 1 : 0);
    for (const ref of [...hits].sort((a, b) => order(a) - order(b))) {
      const c = ref.chapter !== undefined ? p.chapters.find((x) => x.id === ref.chapter) : undefined;
      if (ref.where === 'project.start') p.start = local(p.start);
      else if (ref.where === 'chapter.start' && c) c.start = local(c.start);
      else if (ref.where === 'chapter.pauseSlide' && c?.pauseSlide !== undefined) {
        delete c.pauseSlide;
        ctx.warn(
          `O slide excluído era a tela de Pausa do capítulo "${c.title}": a pausa volta a ser a padrão do jogo (Ctrl+Z desfaz).`,
        );
      } else if (ref.where === 'chapter.hud' && c?.hud) {
        // F6: o HUD sai junto (a interface perguntou "Isto apaga o HUD do capítulo") — na MESMA entrada
        delete c.hud;
        ctx.warn(
          `O slide excluído era o HUD do capítulo "${c.title}": o placar/vida/mochila deixa de aparecer nos slides dele (Ctrl+Z desfaz).`,
        );
      } else if (ref.where === 'project.cover.slide' && p.cover?.slide !== undefined) {
        // capa escolhida em Arquivo › Informações: um slide que não existe faria o `vnbobo build`
        // (integridade ESTRITA) recusar publicar — volta à capa automática, como a Pausa volta à padrão
        const shown = p.cover.image === undefined; // com imagem, a imagem já era a capa
        if (shown) delete p.cover;
        else delete p.cover.slide;
        if (shown) {
          ctx.warn(
            'O slide excluído era a capa do jogo: a capa volta a ser escolhida automaticamente (Arquivo › Informações troca; Ctrl+Z desfaz).',
          );
        }
      }
      // `chapter.watch:…` (Regras do Capítulo): abaixo, como os links; `redirects.slides`: com os saves
    }
    // F6: as ações das Regras do Capítulo levam aos excluídos como um link: com o redirecionamento, ao destino
    // (o MESMO dos links dos slides); sem ele, ficam quebradas (o Verificar mostra) — com aviso
    const rules = hits.filter((r) => r.where.startsWith('chapter.watch:'));
    if (rules.length) {
      if (args.references === 'retarget' || plan.chosen !== undefined) {
        const now = isDraft(p) ? (current(p) as Project) : p;
        const remapped = remapProjectIds(now, { slides: replacement });
        const touched = new Set(rules.map((r) => r.chapter));
        for (const c of p.chapters) {
          const w = remapped.chapters.find((x) => x.id === c.id)?.watches;
          if (touched.has(c.id) && w) c.watches = w;
        }
      } else {
        ctx.warn(
          `${plural(rules.length, 'regra do capítulo levava', 'regras do capítulo levavam')} ao slide excluído e ${rules.length === 1 ? 'ficou quebrada' : 'ficaram quebradas'} (Verificar Jogo mostra; Ctrl+Z desfaz).`,
        );
      }
    }
    // redirecionamentos de save para objetos dos slides apagados (o mapa costuma estar vazio)
    if (Object.keys(base.project.redirects?.objects ?? {}).length) {
      const removed = new Set<string>();
      for (const id of ids) walkObjects(base, id, (o) => void removed.add(o.id));
      dropObjectRedirects(draft, removed);
    }
    // saves: redireciona os apagados que algum save pode conhecer (não os criados nesta sessão)
    const unsaved = new Set(args.unsaved ?? []);
    const fresh = [...replacement].filter(([from]) => !unsaved.has(from));
    const existing = p.redirects?.slides;
    if (existing) for (const [from, to] of Object.entries(existing)) if (gone.has(to)) existing[from] = swap(to);
    if (fresh.length) {
      const redirects = (p.redirects ??= {});
      const slides = (redirects.slides ??= {});
      for (const [from, to] of fresh) slides[from] = to;
    }
    // a seleção fica ONDE o slide estava (o vizinho no capítulo, como o PowerPoint) — mesmo com
    // destino escolhido em outro capítulo: `retargetTo` vale para links e saves, não leva o usuário
    return {
      slide: ctx.selection.slide && gone.has(ctx.selection.slide) ? local(ctx.selection.slide) : ctx.selection.slide,
      slides: [],
      objects: [],
    } satisfies Selection;
  },
});

// ---------------------------------------------------------------------------
// Mover slides (arrastar na faixa de miniaturas, Ctrl+↑/↓)
// ---------------------------------------------------------------------------

export interface MoveSlidesArgs {
  ids: readonly SlideId[];
  /** Destino: posição na seção ANTES de tirar os slides movidos (= o indicador de soltar). */
  to: { chapter: ChapterId; section: SectionId; index: number };
}

/**
 * Move slides (mantendo a ordem relativa) para uma posição de uma seção, inclusive de outro
 * capítulo (IDs são opacos: links e saves continuam valendo). O slide INICIAL e a tela de PAUSA
 * de um capítulo não saem dele (defina outros antes — a integridade exige os dois no capítulo).
 */
export const moveSlides = defineCommand<MoveSlidesArgs>({
  id: 'slide.move',
  label: (a) => (a.ids.length > 1 ? 'Mover Slides' : 'Mover Slide'),
  apply(draft, args, ctx) {
    const base = baseOf(draft);
    const ids = inDocumentOrder(base, args.ids);
    if (!ids.length) throw new CommandError('Nada para mover.');
    // F6: o slide do HUD fica no lugar (a seção "HUD" dele; Jogo › HUD do Capítulo edita)
    refuseHudSlides(base, ids);
    const target = requireSection(draft, args.to.chapter, args.to.section);
    const moving = new Set(ids);
    const places = ids.map((id) => placeOrThrow(base, id));
    let index = args.to.index;
    for (const [k, id] of ids.entries()) {
      const place = places[k] as SlidePlace;
      const chapter = base.project.chapters[place.ci];
      if (place.ci !== target.ci && chapter?.start === id) {
        throw new CommandError('O slide inicial do capítulo não pode sair dele. Defina outro início antes.');
      }
      if (place.ci !== target.ci && chapter?.pauseSlide === id) {
        throw new CommandError('A tela de Pausa do capítulo não pode sair dele. Escolha outra tela de Pausa antes.');
      }
      if (place.ci !== target.ci && chapterSlides(base, place.ci).every((s) => moving.has(s))) {
        throw new CommandError('Um capítulo precisa ter pelo menos um slide.');
      }
      if (place.ci === target.ci && place.si === target.si && place.index < args.to.index) index--;
    }
    const touched = bySection(places);
    touched.set(`${target.ci}:${target.si}`, target);
    for (const { ci, si } of touched.values()) {
      const sec = sectionAt(draft, ci, si);
      if (sec.slides.some((id) => moving.has(id))) sec.slides = sec.slides.filter((id) => !moving.has(id));
    }
    const dest = sectionAt(draft, target.ci, target.si);
    const at = Math.max(0, Math.min(index, dest.slides.length));
    dest.slides = [...dest.slides.slice(0, at), ...ids, ...dest.slides.slice(at)];
    for (const { ci, si } of touched.values()) syncSectionCopiesAt(draft, ci, si);
    // F5: a página NVL/chat resolvida segue a ordem da faixa (re-encadeia ou recusa)
    if (usesF5(base)) rechainMoved(draft, ctx, ids);
  },
});

// ---------------------------------------------------------------------------
// Ocultar Slide
// ---------------------------------------------------------------------------

export interface SetSlidesHiddenArgs {
  ids?: readonly SlideId[];
  hidden: boolean;
}

export const setSlidesHidden = defineCommand<SetSlidesHiddenArgs>({
  id: 'slide.setHidden',
  label: (a) => (a.hidden ? 'Ocultar Slide' : 'Mostrar Slide'),
  apply(draft, args, ctx) {
    const base = baseOf(draft);
    const ids = inDocumentOrder(base, args.ids ?? ctx.selection.slides);
    const places = ids.map((id) => placeOrThrow(base, id));
    for (const id of ids) {
      if (base.slides[id]?.hidden === args.hidden) continue;
      (draft.slides[id] as Draft<Slide>).hidden = args.hidden;
    }
    for (const { ci, si } of bySection(places).values()) syncSectionCopiesAt(draft, ci, si);
  },
});

// ---------------------------------------------------------------------------
// Anotações
// ---------------------------------------------------------------------------

export const setSlideNotes = defineCommand<{ slide: SlideId; notes: string }>({
  id: 'slide.notes',
  label: 'Editar anotações',
  apply(draft, args) {
    placeOrThrow(baseOf(draft), args.slide);
    const slide = draft.slides[args.slide] as Draft<Slide>;
    if ((slide.notes ?? '') === args.notes) return;
    if (args.notes) slide.notes = args.notes;
    else delete slide.notes;
  },
});

// ---------------------------------------------------------------------------
// Links relativos: "Fixar destino antigo" (docs/EDITOR.md §8.7)
// ---------------------------------------------------------------------------

export interface FixRelativeLinksArgs {
  /** Os links do aviso (`relativeLinkNotice`): slide + ordinal + nav + destino antigo. */
  links: readonly RelativeLinkFix[];
}

/**
 * Converte links `next`/`prev` explícitos em `goto` para o destino que tinham ANTES do comando
 * que os mudou (o botão "Fixar destino antigo" do aviso) — numa entrada só. Cada link é achado
 * pelo ordinal de `relativeLinksOf` e só é trocado se ainda for o mesmo `nav`; destino que não
 * existe mais é ignorado, e também o link que JÁ leva ao destino antigo (o comando que o mudou
 * foi desfeito, ou o projeto é outro: o aviso ficou velho). Nenhum link aplicável = recusa.
 */
export const fixRelativeLinks = defineCommand<FixRelativeLinksArgs>({
  id: 'slide.fixRelativeLinks',
  label: (a) => (a.links.length > 1 ? 'Fixar destinos dos links' : 'Fixar destino do link'),
  apply(draft, args) {
    const base = baseOf(draft);
    const index = docIndex(base.project);
    const bySlide = new Map<SlideId, RelativeLinkFix[]>();
    for (const f of args.links) {
      if (!placeOf(base.project, f.to)) continue;
      if (resolveSequential(index, f.slide, f.nav) === f.to) continue;
      const list = bySlide.get(f.slide) ?? [];
      list.push(f);
      bySlide.set(f.slide, list);
    }
    let count = 0;
    for (const [sid, fixes] of bySlide) {
      // os ordinais vêm do slide CRU (`relativeLinkChanges` lê o cru): num vinculado, os links dos
      // objetos herdados são do slide que os define
      const view = rawSlide(base, sid);
      if (!view) continue;
      const fixed = fixedRelativeLinks(view, fixes);
      if (!fixed) continue;
      count += fixed.count;
      for (const [oid, keys] of fixed.objects) patchObject(draft, sid, oid, keys as ObjectPatch);
      const slide = draft.slides[sid] as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(fixed.slide)) slide[k] = v;
    }
    if (!count) throw new CommandError('Os links mudaram desde o aviso: nada para fixar.');
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'slide.new': (f) => [{ after: f.slide }, { section: { chapter: f.chapter, section: f.section } }],
  'slide.duplicate': (f) => [
    { ids: [f.slide] },
    { ids: [f.otherSlide, f.slide], to: { chapter: f.chapter, section: f.section, index: 0 } },
  ],
  'slide.delete': (f) => [
    { ids: [f.otherSlide], references: 'retarget' },
    { ids: [f.otherSlide], retargetTo: f.slide },
  ],
  'slide.move': (f) => [{ ids: [f.slide], to: { chapter: f.chapter, section: f.section, index: 2 } }],
  'slide.setHidden': (f) => [{ ids: [f.otherSlide], hidden: true }],
  'slide.notes': (f) => [{ slide: f.slide, notes: 'anotação' }],
  'slide.fixRelativeLinks': (f) => [{ links: [{ slide: f.slide, ordinal: 0, nav: 'prev', to: f.otherSlide }] }],
};
