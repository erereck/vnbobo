/**
 * TRANSBORDO da fala na vaga (dono: V03 — docs/PLANO_F5.md V03; FORMATO §5.3.2 `DialogueLine.fit`): o Painel de
 * Fala e o colar do Modo Roteiro MEDEM a fala na vaga `dialogue` do layout (a medida do E09: o próprio
 * `@vnbobo/render` fora da tela, `text/measure.ts`) e gravam `line.fit` (escala da fonte e redução do
 * espaçamento — o "Reduzir o texto" da Fala v0, por fala) quando ela não cabe: nunca fica uma fala
 * transbordando; o aviso fica só para o que nem o ajuste mínimo resolve.
 *
 * A vaga medida é a que o resolvedor monta (`resolveSlide` do formato, com a fala NOVA e SEM o ajuste
 * gravado): o corpo do modelo, o parágrafo da fala com a ênfase, a tinta, o "Nome: " do NVL/inline. NVL: o
 * texto acumulado da página — vale o ajuste da fala mais nova, então mudar uma fala da página mede também as
 * seguintes dela. Chat: a mensagem da fala. Sem navegador (testes em Node/happy-dom) nada é medido.
 *
 * Três usos (correção final da V03 — o ajuste era medido só quando o TEXTO era digitado):
 * - `measureLineFits`: o texto digitado (Painel, Modo Roteiro);
 * - `refitLines`: o texto MOSTRADO mudou sem digitar — o falante (o "Nome: " do inline/NVL), o "???", a página
 *   nova (juntar/separar páginas NVL), o lado (a vaga de cada lado) —: mede de novo as falas atingidas;
 * - `paginateLines`: o COLAR — mede cada fala nova na ordem e, numa página NVL, a fala que obrigaria a página a
 *   ENCOLHER o texto (ou não caberia) abre **página nova** (`clear`): colar 30 falas numa cena NVL nunca empilha tudo
 *   numa página a 25 %.
 */
import {
  chatMessageId,
  INHERITANCE_MAX_DEPTH,
  InheritanceError,
  resolveSlide,
  type DialogueLine,
  type LineFit,
  type LineRun,
  type ResolvedSlide,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { dependentsOf, resolvedOf } from '../doc/slide-view.ts';
import { orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { createTextMeasurer, innerTextHeight, SHRINK_STEPS, type TextMeasurer } from '../text/measure.ts';
import type { AssetResolver } from '@vnbobo/render';

/** Folga (pt) para "cabe" — a mesma da medida do E09. */
const FIT_SLACK = 0.5;

/** O menor passo do "Reduzir o texto" (escala, entrelinha). */
const MIN_STEP = SHRINK_STEPS[SHRINK_STEPS.length - 1] as readonly [number, number];

export interface LineFitResult {
  /** Ajuste por slide (`null` = cabe sem ajuste). */
  readonly fits: Record<SlideId, LineFit | null>;
  /** Slides em que a fala não cabe nem com o ajuste mínimo. */
  readonly overflow: SlideId[];
}

/** O colar: o ajuste de cada fala e as falas que abriram página nova (NVL). */
export interface PaginateResult extends LineFitResult {
  /** Falas que passam a começar uma página nova (`line.clear`), na ordem da faixa. */
  readonly pages: SlideId[];
}

/** Quem mede (o do E09 no navegador; os testes passam um falso). */
export type FitMeasurer = Pick<TextMeasurer, 'fit' | 'contentHeight' | 'dispose'>;

/** O medidor do navegador (`null` sem layout: Node/happy-dom). */
export function browserMeasurer(doc: EditorDoc, assets: AssetResolver | null): FitMeasurer | null {
  if (!assets || typeof document === 'undefined') return null;
  return createTextMeasurer({ project: doc.project, assets });
}

/** As falas cujo texto MOSTRADO muda com a fala de `slide` (ela e, no NVL, as seguintes da mesma página). */
export function fitTargets(doc: EditorDoc, slide: SlideId): SlideId[] {
  const r = resolvedOf(doc, slide);
  if (!r?.line) return [];
  if (r.behavior !== 'nvl') return [slide];
  const out: SlideId[] = [slide];
  for (const d of dependentsOf(doc, slide)) {
    const rd = resolvedOf(doc, d);
    if (rd?.line && rd.behavior === 'nvl' && rd.lines.some((l) => l.slide === slide)) out.push(d);
    if (out.length > INHERITANCE_MAX_DEPTH + 1) break;
  }
  return out;
}

type Lookup = (id: SlideId) => Slide | undefined;

/**
 * O documento visto pelo resolvedor SEM o ajuste gravado das falas de `strip`, com `runs` na fala de `edited` e
 * com as mudanças de `extra` (a página nova que o colar decidiu, antes de gravar).
 */
function lookupFor(
  doc: EditorDoc,
  strip: ReadonlySet<SlideId>,
  edited?: SlideId,
  runs?: readonly LineRun[],
  extra?: ReadonlyMap<SlideId, Partial<DialogueLine>>,
): Lookup {
  return (id) => {
    const s = doc.slides[id];
    if (!s?.line) return s;
    const more = extra?.get(id);
    if (!strip.has(id) && id !== edited && !more) return s;
    let line: DialogueLine = { ...s.line, ...(more ?? {}) };
    if (strip.has(id) || id === edited) {
      const { fit: _f, ...rest } = line;
      void _f;
      line = rest;
    }
    if (id === edited && runs) line = { ...line, runs: [...runs] };
    return { ...s, line };
  };
}

function resolveWith(doc: EditorDoc, slide: SlideId, lookup: Lookup): ResolvedSlide | null {
  try {
    return resolveSlide(doc.project, slide, lookup);
  } catch (e) {
    if (e instanceof InheritanceError) return null;
    throw e;
  }
}

/**
 * A vaga `dialogue` que MOSTRA a fala no resolvido: no chat, a mensagem da fala; senão a 1ª vaga de fala visível (um
 * layout com uma vaga por LADO esconde a do outro lado — medir a escondida mediria a caixa errada).
 */
export function dialogueSlot(r: ResolvedSlide, slide: SlideId): ShapeObject | null {
  const slots = r.layout?.slots?.filter((s) => s.role === 'dialogue') ?? [];
  if (!slots.length || !r.layout || !r.line) return null;
  let fallback: ShapeObject | null = null;
  for (const slot of slots) {
    const id = r.behavior === 'chat' ? chatMessageId(r.layout.id, slot.object, slide) : slot.object;
    const o = r.slide.objects.find((x) => x.id === id);
    if (o?.kind !== 'shape' || !o.text) continue;
    if (!o.hidden) return o as ShapeObject;
    fallback ??= o as ShapeObject;
    if (r.behavior === 'chat') break;
  }
  return fallback;
}

/** O corpo da vaga para medir: "Reduzir o texto quando houver excesso", sem escala. */
function measurable(body: TextBody): TextBody {
  const { fontScale: _s, lineSpaceReduction: _l, ...rest } = body;
  void _s;
  void _l;
  return { ...rest, autofit: 'normal' };
}

/** A medida de UMA fala: o ajuste (`null` = cabe), se nem o mínimo resolve e quantas falas a página mostra. */
interface OneFit {
  readonly fit: LineFit | null;
  readonly overflow: boolean;
  /** Falas na vaga (NVL: as da página até esta). */
  readonly lines: number;
}

function measureOne(doc: EditorDoc, slide: SlideId, lookup: Lookup, measurer: FitMeasurer): OneFit | null {
  const r = resolveWith(doc, slide, lookup);
  const o = r ? dialogueSlot(r, slide) : null;
  if (!r || !o) return null;
  const lines = r.behavior === 'nvl' ? r.lines.length : 1;
  const body = measurable(o.text as TextBody);
  const fit = measurer.fit(o, body);
  if (!fit || fit.fontScale === undefined) return null;
  if (fit.fontScale >= 1) return { fit: null, overflow: false, lines };
  const lf: LineFit = {
    fontScale: fit.fontScale,
    ...(fit.lineSpaceReduction ? { lineSpaceReduction: fit.lineSpaceReduction } : {}),
  };
  let overflow = false;
  if (fit.fontScale <= (MIN_STEP[0] as number)) {
    const h = measurer.contentHeight(o, { ...body, fontScale: MIN_STEP[0], lineSpaceReduction: MIN_STEP[1] });
    overflow = h !== null && h > innerTextHeight(o, body) + FIT_SLACK;
  }
  return { fit: lf, overflow, lines };
}

const scaleOf = (fit: LineFit | null | undefined): number => fit?.fontScale ?? 1;

const sameFit = (a: LineFit | null | undefined, b: LineFit | null | undefined): boolean =>
  scaleOf(a) === scaleOf(b) && (a?.lineSpaceReduction ?? 0) === (b?.lineSpaceReduction ?? 0);

/**
 * O ajuste MEDIDO das falas que a fala de `slide` (com o texto `runs`) muda. `measurer` = o do navegador
 * (`browserMeasurer`); sem medidor, nada (`fits` vazio: o documento fica como está).
 */
export function measureLineFits(
  doc: EditorDoc,
  slide: SlideId,
  runs: readonly LineRun[] | undefined,
  measurer: FitMeasurer | null,
  targets: readonly SlideId[] = fitTargets(doc, slide),
): LineFitResult {
  const fits: Record<SlideId, LineFit | null> = {};
  const overflow: SlideId[] = [];
  if (!measurer) return { fits, overflow };
  for (const t of targets) {
    const m = measureOne(doc, t, lookupFor(doc, new Set([t]), slide, runs), measurer);
    if (!m) continue;
    fits[t] = m.fit;
    if (m.overflow) overflow.push(t);
  }
  return { fits, overflow };
}

/** `ids` na ordem da faixa (sem repetir; os que não estão na faixa saem). */
function inStripOrder(doc: EditorDoc, ids: Iterable<SlideId>): SlideId[] {
  const want = new Set(ids);
  if (!want.size) return [];
  return orderedSlideIds(doc.project).filter((id) => want.has(id));
}

/**
 * O texto MOSTRADO das falas de `slides` mudou SEM digitar (o falante, o "???", a página nova, o lado): mede de
 * novo cada uma e, no NVL, as seguintes da página (`fitTargets`). Devolve só os ajustes que DIFEREM do gravado (o
 * resto fica) e as falas que nem o mínimo resolve — essas também quando o ajuste gravado já era o mínimo.
 */
export function refitLines(
  doc: EditorDoc,
  slides: readonly SlideId[],
  measurer: FitMeasurer | null,
  /** `expand: false` = mede SÓ `slides` (sem as seguintes da página NVL) — "Reajustar o texto das falas" (V08), que já
   *  passa todas as falas e mede em fatias: sem isto a fatia da 1ª fala de uma página mediria a página inteira de novo. */
  opts: { expand?: boolean } = {},
): LineFitResult {
  const fits: Record<SlideId, LineFit | null> = {};
  const overflow: SlideId[] = [];
  if (!measurer) return { fits, overflow };
  const targets = inStripOrder(doc, opts.expand === false ? slides : slides.flatMap((s) => fitTargets(doc, s)));
  for (const t of targets) {
    const m = measureOne(doc, t, lookupFor(doc, new Set([t])), measurer);
    if (!m) continue;
    if (!sameFit(m.fit, doc.slides[t]?.line?.fit)) fits[t] = m.fit;
    if (m.overflow) overflow.push(t);
  }
  return { fits, overflow };
}

/**
 * O ajuste das falas COLADAS (`slides`, já no documento): cada uma medida na ordem da faixa e, depois delas, as
 * seguintes da mesma página NVL (que passam a mostrar o texto colado). Numa página NVL, a fala que obrigaria a página
 * a encolher MAIS do que já estava (ou que não caberia nem no mínimo) começa uma **página nova** (`pages` → `clear`):
 * a página colada nunca encolhe o texto para caber mais falas (sozinha, a fala nunca mostra mais texto que na página;
 * se nem sozinha cabe, ela encolhe e o aviso diz o slide). Chat (as mensagens sobem e somem por cima), ADV, balão e
 * inline: só o ajuste de cada fala.
 */
export function paginateLines(
  doc: EditorDoc,
  slides: readonly SlideId[],
  measurer: FitMeasurer | null,
): PaginateResult {
  const fits: Record<SlideId, LineFit | null> = {};
  const overflow: SlideId[] = [];
  const pages: SlideId[] = [];
  if (!measurer || !slides.length) return { fits, overflow, pages };
  const pasted = inStripOrder(doc, slides);
  const last = pasted[pasted.length - 1] as SlideId | undefined;
  const pastedSet = new Set(pasted);
  const followers = last ? inStripOrder(doc, fitTargets(doc, last)).filter((id) => !pastedSet.has(id)) : [];
  const extra = new Map<SlideId, Partial<DialogueLine>>();
  /** O ajuste de uma fala da página antes desta (o medido agora ou o gravado). */
  const scaleBefore = (id: SlideId): number => (id in fits ? scaleOf(fits[id]) : scaleOf(doc.slides[id]?.line?.fit));
  for (const t of [...pasted, ...followers]) {
    const lookup = lookupFor(doc, new Set([t]), undefined, undefined, extra);
    const r = resolveWith(doc, t, lookup);
    if (!r?.line) continue;
    let m = measureOne(doc, t, lookup, measurer);
    if (!m) continue;
    const prev = r.behavior === 'nvl' && r.lines.length > 1 ? r.lines[r.lines.length - 2]?.slide : undefined;
    // a fala ENCOLHERIA a página (ou não caberia): começa a página dela — sozinha ela nunca mostra mais texto
    if (prev !== undefined && !doc.slides[t]?.line?.clear && (m.overflow || scaleOf(m.fit) < scaleBefore(prev))) {
      extra.set(t, { ...(extra.get(t) ?? {}), clear: true });
      pages.push(t);
      m = measureOne(doc, t, lookupFor(doc, new Set([t]), undefined, undefined, extra), measurer) ?? m;
    }
    fits[t] = m.fit;
    if (m.overflow) overflow.push(t);
  }
  return { fits, overflow, pages };
}

/** As falas que NÃO cabem com o ajuste gravado (o que o `line.fit` de hoje deixa transbordar) — conferência. */
export function overflowingLines(doc: EditorDoc, slides: readonly SlideId[], measurer: FitMeasurer | null): SlideId[] {
  if (!measurer) return [];
  const out: SlideId[] = [];
  for (const s of slides) {
    const r = resolvedOf(doc, s);
    const o = r ? dialogueSlot(r, s) : null;
    if (!o) continue;
    const h = measurer.contentHeight(o, o.text as TextBody);
    if (h !== null && h > innerTextHeight(o, o.text as TextBody) + FIT_SLACK) out.push(s);
  }
  return out;
}
