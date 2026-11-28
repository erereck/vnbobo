/**
 * Links relativos de HUBS (E13 — "Converter links relativos de hubs com um clique", docs/EDITOR.md §8.7):
 * botões "Próximo slide"/"Slide anterior" explícitos de hubs, menus e salas (JANTAR: 54 `prev` de "voltar
 * ao hub"). O destino deles é a ORDEM dos slides — inserir ou mover slides o muda sem aviso. PURO.
 *
 * Ficam de fora:
 * - o avanço da fala (o `next` de um slide "tocar em qualquer lugar" ou do botão ▶ `advance-button`):
 *   segue a ordem de propósito (`RelativeLink.speech`);
 * - as SEQUÊNCIAS COMUNS ("Próximo slide" → o slide seguinte de uma história, "Slide anterior" de um
 *   livro): lá seguir a ordem é o que se quer — um slide inserido no meio entra na sequência. Fixar
 *   esses links pularia o slide inserido em silêncio (e tiraria deles o aviso de links relativos do E01).
 *
 * Um link `origem → destino` é DE HUB quando (`hubLink`):
 * - o destino é um MENU: 2+ destinos diferentes, ao menos um por link direto ("Ir para", "Ir e voltar"…)
 *   ou com escolhas — o mesmo "virou menu" do EDITOR §11.4, regra 6 (só "Anterior" + "Próximo" é página
 *   de livro, não menu);
 * - o destino tem VÁRIAS ENTRADAS: além deste link, outro slide leva a ele por link direto (é um lugar
 *   para onde se pula — hub, sala —, não só "o seguinte");
 * - a ORIGEM é um menu (o "Próximo" no meio das setas de um hub).
 */
import { resolveSequential, type ObjectId, type Slide, type SlideId } from '@vnbobo/format';
import { docIndex, orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { refsOf, relativeLinksOf, type RelativeNav } from '../doc/refs.ts';
import { viewSlide } from '../doc/slide-view.ts';

export interface LooseLink {
  readonly slide: SlideId;
  /** Ordinal de `relativeLinksOf` (identifica a ação junto com `where`/`objectId`). */
  readonly ordinal: number;
  readonly nav: RelativeNav;
  readonly where: string;
  readonly objectId?: ObjectId;
  /** Destino de AGORA (o "Ir para" que a conversão grava). */
  readonly to: SlideId;
}

const directMemo = new WeakMap<Slide, readonly SlideId[]>();

/**
 * Destinos por link DIRETO de um slide (ações com slide: `goto`, `call`, sorteio, checkpoint…), sem ele
 * mesmo — do índice de referências do E01 (`refsOf`, memoizado e aquecido em segundo plano depois de
 * abrir: no editor a conta já está pronta quando o Verificar termina).
 */
function directTargets(slide: Slide): readonly SlideId[] {
  const hit = directMemo.get(slide);
  if (hit) return hit;
  const list = [...new Set(refsOf(slide).slides)].filter((id) => id !== slide.id);
  if (Object.isFrozen(slide)) directMemo.set(slide, list);
  return list;
}

/** O grafo de navegação dos slides CARREGADOS que a classificação usa. */
interface NavGraph {
  /** Slides que levam a cada slide por link direto. */
  readonly directIn: ReadonlyMap<SlideId, ReadonlySet<SlideId>>;
  /** Slides que são menus. */
  readonly menus: ReadonlySet<SlideId>;
}

function navGraph(doc: EditorDoc, order: readonly SlideId[]): NavGraph {
  const index = docIndex(doc.project);
  const directIn = new Map<SlideId, Set<SlideId>>();
  const menus = new Set<SlideId>();
  for (const id of order) {
    const slide = viewSlide(doc, id);
    if (!slide) continue;
    const direct = directTargets(slide);
    for (const to of direct) {
      const set = directIn.get(to);
      if (set) set.add(id);
      else directIn.set(to, new Set([id]));
    }
    const all = new Set(direct);
    for (const l of relativeLinksOf(slide)) {
      const to = resolveSequential(index, id, l.nav);
      if (to) all.add(to);
    }
    if ((slide.choices && direct.length > 0) || (direct.length > 0 && all.size >= 2)) menus.add(id);
  }
  return { directIn, menus };
}

/** O link `from → to` é de hub (regras no topo). */
function hubLink(g: NavGraph, from: SlideId, to: SlideId): boolean {
  if (g.menus.has(to) || g.menus.has(from)) return true;
  const entries = g.directIn.get(to);
  return !!entries && [...entries].some((s) => s !== from);
}

/**
 * Os `next`/`prev` explícitos DE HUB que não são avanço de fala e têm destino (o `prev` do 1º slide e o
 * `next` do último — fim do capítulo — ficam: não há slide para fixar). Na ordem dos slides.
 */
export function looseRelativeLinks(doc: EditorDoc): LooseLink[] {
  const index = docIndex(doc.project);
  const order = orderedSlideIds(doc.project);
  let graph: NavGraph | null = null;
  const out: LooseLink[] = [];
  for (const id of order) {
    const slide = viewSlide(doc, id);
    if (!slide) continue;
    for (const l of relativeLinksOf(slide)) {
      if (l.speech) continue;
      const to = resolveSequential(index, id, l.nav);
      if (!to) continue;
      // o grafo só é montado quando há algum candidato (projeto sem links relativos não paga)
      graph ??= navGraph(doc, order);
      if (!hubLink(graph, id, to)) continue;
      out.push({
        slide: id,
        ordinal: l.ordinal,
        nav: l.nav,
        where: l.where,
        ...(l.objectId ? { objectId: l.objectId } : {}),
        to,
      });
    }
  }
  return out;
}
