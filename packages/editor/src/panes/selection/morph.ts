/**
 * Painel de Seleção — o TRANSFORMAR (Morph) e o entrar/sair de grupo (PURO, sem DOM).
 *
 * O jogo casa os objetos de dois slides pelo `planMorph` do runtime (`@vnbobo/runtime/core`): só
 * os de TOPO casam, e um grupo casa como UMA unidade (o conteúdo dele são os filhos; os filhos
 * acompanham a caixa do grupo). Por isso tirar um objeto de um grupo, ou pôr num, mexe na transição
 * mesmo com a posição igual: o grupo que casava deixa de casar (vira esmaecer), o objeto passa a
 * casar sozinho, ou a caixa que se move muda. O painel RECUSA esse soltar (`morphBlock`) quando o
 * slide troca Transformar com algum vizinho (`morphLinks`) e o plano do Morph MUDARIA: os pares
 * mudam, ou um grupo mexido pelo soltar está num par (as caixas dele carregam os de dentro). Soltar
 * que só troca quem ESMAECE junto com quem (nada casado) continua livre: esmaecer é igual dos dois
 * jeitos.
 *
 * Vizinhos conferidos — quem entra NESTE slide quando ele tem Transformar (o anterior na ordem, quem
 * tem "ir para"/"chamar"/sorteio/fim de jogo/ponto de retorno para ele, o seguinte com "anterior"
 * explícito) e os slides para onde ESTE leva (o seguinte, o anterior com "anterior" explícito, os
 * links dele) que entram com Transformar. Visibilidade: o `planMorph` só casa objetos visíveis; o
 * painel confere as duas hipóteses (a de início — `hidden` — e "tudo visível", porque ações podem
 * mostrar objetos antes da saída). Slide vizinho ainda não carregado = não dá para conferir: recusa.
 */
import {
  forEachReference,
  resolveSequential,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { planMorph, type MorphPlan } from '@vnbobo/runtime/core';
import { docIndex, placeOf, type EditorDoc } from '../../doc/model.ts';
import { incomingSlideRefs, relativeLinksOf } from '../../doc/refs.ts';
import { viewSlide } from '../../doc/slide-view.ts';

/** Um vizinho com quem o slide troca Transformar. */
export interface MorphLink {
  /** O outro slide. */
  readonly slide: SlideId;
  /**
   * `from` = este slide entra com Transformar vindo do outro; `to` = o outro entra com Transformar
   * vindo deste; `unknown` = o outro ainda não foi carregado (não dá para saber nem conferir).
   */
  readonly role: 'from' | 'to' | 'unknown';
  /** O slide visto do outro lado (`null` = não carregado). */
  readonly other: Slide | null;
  /** "slide 12" (posição no capítulo, como nas miniaturas) — para a mensagem. */
  readonly label: string;
}

const isMorph = (s: Slide | null | undefined): boolean => s?.transition?.type === 'morph';

/** "slide N" (posição no capítulo dele; de outro capítulo, com o título). */
export function slideLabelOf(doc: EditorDoc, id: SlideId, from?: SlideId): string {
  const place = placeOf(doc.project, id);
  if (!place) return `slide ${id}`;
  const here = from ? placeOf(doc.project, from) : null;
  if (here && here.ci !== place.ci) {
    const title = doc.project.chapters[place.ci]?.title ?? '';
    return title ? `slide ${place.number} de “${title}”` : `slide ${place.number}`;
  }
  return `slide ${place.number}`;
}

/** Slides para onde `slide` leva por um link explícito (`ir para`, `chamar`, sorteio, fim de jogo, ponto de retorno). */
function linkedSlides(slide: Slide): SlideId[] {
  const out: SlideId[] = [];
  forEachReference(slide, (ref) => {
    if (ref.definition || ref.kind !== 'slide' || ref.where === 'inherits.from') return;
    out.push(ref.id);
  });
  return out;
}

const hasExplicitPrev = (s: Slide | null): boolean => !!s && relativeLinksOf(s).some((l) => l.nav === 'prev');

const linksMemo = new WeakMap<EditorDoc, Map<SlideId, readonly MorphLink[]>>();

/**
 * Vizinhos com quem o slide `id` troca Transformar (vazio = nenhum: entrar/sair de grupo não mexe
 * em transição). Memoizado pelo documento (imutável). Só olha os links que ENTRAM no slide quando
 * ele mesmo tem Transformar (o índice de referências do E01, aquecido depois da abertura).
 */
export function morphLinks(doc: EditorDoc, id: SlideId): readonly MorphLink[] {
  let memo = linksMemo.get(doc);
  const hit = memo?.get(id);
  if (hit) return hit;
  const slide = viewSlide(doc, id);
  const out: MorphLink[] = [];
  if (slide) {
    const index = docIndex(doc.project);
    const seen = new Set<string>();
    const add = (other: SlideId, role: 'from' | 'to'): void => {
      const o = viewSlide(doc, other);
      const r = o ? role : 'unknown';
      const key = `${other}|${r}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ slide: other, role: r, other: o, label: slideLabelOf(doc, other, id) });
    };
    // 1) ESTE entra com Transformar: quem chega nele
    if (isMorph(slide)) {
      const loc = index.location.get(id);
      const list = loc ? (index.chapterSlides.get(loc.chapter) ?? []) : [];
      if (loc) {
        // o "próximo" de quem vem antes (o anterior; com ocultos no meio, o visível antes deles)
        for (let j = loc.index - 1; j >= 0; j--) {
          const p = list[j] as SlideId;
          if (resolveSequential(index, p, 'next') === id) add(p, 'from');
          if (!index.hidden.has(p)) break;
        }
        // o "anterior" EXPLÍCITO de quem vem depois
        for (let j = loc.index + 1; j < list.length; j++) {
          const n = list[j] as SlideId;
          const ns = viewSlide(doc, n);
          if (resolveSequential(index, n, 'prev') === id && (!ns || hasExplicitPrev(ns))) add(n, 'from');
          if (!index.hidden.has(n)) break;
        }
      }
      for (const from of incomingSlideRefs(doc, new Set([id])).get(id) ?? []) add(from, 'from');
    }
    // 2) ESTE leva a um slide que entra com Transformar
    const targets = new Set<SlideId>();
    const next = resolveSequential(index, id, 'next');
    if (next) targets.add(next);
    if (hasExplicitPrev(slide)) {
      const prev = resolveSequential(index, id, 'prev');
      if (prev) targets.add(prev);
    }
    for (const t of linkedSlides(slide)) targets.add(t);
    for (const t of targets) {
      const o = viewSlide(doc, t);
      if (!o || isMorph(o)) add(t, 'to');
    }
  }
  if (!memo) {
    memo = new Map();
    linksMemo.set(doc, memo);
  }
  memo.set(id, out);
  return out;
}

// ---------------------------------------------------------------------------
// O soltar mexeria no Transformar?
// ---------------------------------------------------------------------------

/** O soltar visto pelo Morph: quem muda de pai (e para onde) e a lista final do destino. */
export interface MorphMove {
  /** Objetos movidos (sem os que vão dentro de um grupo movido). */
  readonly ids: readonly ObjectId[];
  /** Pai de destino (`null` = slide). */
  readonly parent: ObjectId | null;
  /** Ordem final da lista do destino (IDs, ordem de desenho). */
  readonly order: readonly ObjectId[];
}

/** O que recusa: o vizinho e o grupo de topo mexido (ou o próprio objeto, se ele é de topo). */
export interface MorphBlock {
  readonly link: MorphLink;
  /** O objeto (de topo) cujo par muda ou que está num par e seria mexido. */
  readonly unit: ObjectId;
}

/** Objetos por ID (inclusive filhos) e o de TOPO acima de cada um. */
function index(objects: readonly SceneObject[]): { byId: Map<ObjectId, SceneObject>; top: Map<ObjectId, ObjectId> } {
  const byId = new Map<ObjectId, SceneObject>();
  const top = new Map<ObjectId, ObjectId>();
  const walk = (list: readonly SceneObject[], root: ObjectId | null): void => {
    for (const o of list) {
      byId.set(o.id, o);
      top.set(o.id, root ?? o.id);
      if (o.kind === 'group') walk(o.children, root ?? o.id);
    }
  };
  walk(objects, null);
  return { byId, top };
}

/**
 * O slide DEPOIS do soltar, só na ESTRUTURA (quem está dentro de quem, na ordem) — o que o Morph lê:
 * IDs, nomes, `identity`, tipo e conteúdo (imagem/texto/forma; grupo = conteúdo dos filhos). Posição
 * e caixa não entram (o `reparentObjects` do E01 mantém a posição; a caixa de um grupo casado é
 * protegida à parte). Grupo que fica vazio sai, como no comando.
 */
export function movedStructure(slide: Slide, move: MorphMove): Slide {
  const { byId } = index(slide.objects);
  const moving = new Set(move.ids);
  const rebuild = (list: readonly SceneObject[], parent: ObjectId | null): SceneObject[] => {
    const base =
      parent === move.parent
        ? move.order.flatMap((id) => {
            const o = byId.get(id);
            return o ? [o] : [];
          })
        : list.filter((o) => !moving.has(o.id));
    const out: SceneObject[] = [];
    for (const o of base) {
      if (o.kind !== 'group') {
        out.push(o);
        continue;
      }
      const kids = rebuild(o.children, o.id);
      if (!kids.length && o.children.length) continue; // esvaziado: sai
      out.push(
        kids.length === o.children.length && kids.every((k, i) => k === o.children[i]) ? o : { ...o, children: kids },
      );
    }
    return out;
  };
  return { ...slide, objects: rebuild(slide.objects, null) };
}

/** Pares do Morph comparáveis (ordem não importa). */
const pairsKey = (plan: MorphPlan): string =>
  plan.pairs
    .map((p) => `${p.from}>${p.to}:${p.rule}`)
    .sort()
    .join('|');

/** Hipóteses de visibilidade: a de início (`hidden` dos de topo) e "tudo visível". */
function visibilities(...slides: readonly Slide[]): ((id: ObjectId) => boolean)[] {
  const hidden = new Set<ObjectId>();
  for (const s of slides) for (const o of s.objects) if (o.hidden === true) hidden.add(o.id);
  return [(id) => !hidden.has(id), () => true];
}

/**
 * Recusa de um soltar que mexeria no Transformar com algum vizinho (`links`). `move` = o soltar (do
 * plano do painel); `changing` = os movidos que trocam de pai. `null` = pode (nenhum vizinho com
 * Transformar, ou só muda quem esmaece junto com quem).
 */
export function morphBlock(
  slide: Slide,
  move: MorphMove,
  changing: readonly ObjectId[],
  links: readonly MorphLink[],
): MorphBlock | null {
  if (!links.length || !changing.length) return null;
  const before = index(slide.objects);
  const after = movedStructure(slide, move);
  const afterIdx = index(after.objects);
  // grupos de topo mexidos: o de topo acima de cada movido, antes e depois
  const touched: ObjectId[] = [];
  for (const id of changing) {
    for (const t of [before.top.get(id), afterIdx.top.get(id)]) if (t && !touched.includes(t)) touched.push(t);
  }
  const cite = (unit?: ObjectId): ObjectId => unit ?? (touched[0] as ObjectId);
  for (const link of links) {
    const other = link.other;
    if (!other || link.role === 'unknown') return { link, unit: cite() };
    if (other.id === slide.id) return { link, unit: cite() }; // volta para ele mesmo: os dois lados mudam
    const pairOf = (s: Slide, o: Slide): ((v: (id: ObjectId) => boolean) => MorphPlan) =>
      link.role === 'from' ? (v) => planMorph(o, s, v) : (v) => planMorph(s, o, v);
    const side = (p: MorphPlan): Set<ObjectId> => new Set(p.pairs.map((x) => (link.role === 'from' ? x.to : x.from)));
    for (const v of visibilities(slide, after, other)) {
      const p0 = pairOf(slide, other)(v);
      const p1 = pairOf(after, other)(v);
      const paired0 = side(p0);
      const paired1 = side(p1);
      // um grupo de topo mexido que está num par: a caixa/o conteúdo que se move mudaria
      const hit = touched.find((t) => paired0.has(t) || paired1.has(t));
      if (hit) return { link, unit: hit };
      if (pairsKey(p0) !== pairsKey(p1)) return { link, unit: cite() };
    }
  }
  return null;
}

/**
 * REORDENAR no mesmo pai (sempre permitido: a ordem de desenho é o que a pessoa pediu) muda os pares
 * do Transformar com algum vizinho? O conteúdo de um grupo, para o Morph, são os filhos SEM a ordem
 * (`morphContentKey`, desde a W6 — pedido 1 do E10): trocar a ordem dentro de um grupo não muda nada; trocar
 * a ordem de desenho de TOPO muda qual candidato casa primeiro. Devolve o 1º vizinho afetado (o painel
 * AVISA depois de aplicar; Ctrl+Z desfaz) ou `null`.
 */
export function morphPairsChange(slide: Slide, move: MorphMove, links: readonly MorphLink[]): MorphLink | null {
  if (!links.length) return null;
  const after = movedStructure(slide, move);
  for (const link of links) {
    const other = link.other;
    if (!other || link.role === 'unknown' || other.id === slide.id) continue;
    for (const v of visibilities(slide, after, other)) {
      const plan = (s: Slide): MorphPlan => (link.role === 'from' ? planMorph(other, s, v) : planMorph(s, other, v));
      if (pairsKey(plan(slide)) !== pairsKey(plan(after))) return link;
    }
  }
  return null;
}
