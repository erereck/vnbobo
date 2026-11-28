/**
 * "O alcance nunca é invisível" (PLANO_F5 regra 7, EDITOR §12.1): toda edição que muda MAIS de um slide
 * diz, no mesmo gesto, onde mudou — "Mudou também 11 falas vinculadas: slides 2–12 (Ctrl+Z desfaz)";
 * "aplicado aos slides 10–14 e 230–236; o 15 tem valor próprio e ficou como estava"; "Só nesta fala: as
 * 11 falas que herdam deste slide continuam como estavam".
 *
 * PURO: compara o PALCO resolvido de antes × depois nos slides que a entrada da história tocou e nos
 * descendentes deles (os patches dizem quais crus mudaram). Quem chama: `reach-watch.ts`.
 *
 * DESEMPENHO (PLANO_F5 V02 (i): base com 200 dependentes ≤ 100 ms até as miniaturas): resolver o antes
 * e o depois dos 200 custava mais que o comando (~20 ms no Node, 50–80 ms no Edge carregado). Quando a
 * entrada só troca chaves de objetos do PALCO, sobrescritas e remoções (o caso das edições com alcance),
 * a comparação é pela CADEIA CRUA dos objetos tocados (`chainObjectKey` do slide-view: o objeto de quem define + as
 * sobrescritas da cadeia, como `applyOverride` do formato as aplica) — sem resolver ninguém. Os casos
 * em que o resolvedor faz mais que isso (objeto do LAYOUT — vagas com a cor do falante, o lado, o texto
 * da fala —, objeto com `raster`, cadeia incompleta) e qualquer outra mudança caem na comparação do
 * resolvido de verdade, slide a slide (`{ full: true }` força: é a referência dos testes).
 */
import type { Patch } from 'immer';
import {
  createSlideResolver,
  hasF5Fields,
  InheritanceError,
  INHERITANCE_MAX_DEPTH,
  OVERRIDABLE_KEYS,
  overrideApplies,
  type LayoutDef,
  type LayoutId,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { usesF5 } from '../doc/commands/link.ts';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import { chainObjectKey, dependentsOf, objectsTouchedBy, viewSlide } from '../doc/slide-view.ts';

export interface Reach {
  /** Slides (fora o atual) cujo palco resolvido MUDOU. */
  readonly changed: readonly SlideId[];
  /** Gravados pela edição mas com o MESMO palco (a compensação do "Só nesta fala"). */
  readonly compensated: readonly SlideId[];
  /** Descendentes dos que mudaram que ficaram IGUAIS sem ser gravados (valor próprio). */
  readonly kept: readonly SlideId[];
  /**
   * Edição do LAYOUT ("Todas as falas com o layout X") que NÃO mudou o slide atual: ele (ou a cadeia
   * dele) tem valor próprio — a barra diz e aponta Restaurar herança.
   */
  readonly currentKept?: boolean;
}

/**
 * Chaves do slide CRU que mudam o PALCO resolvido (objetos e fundo): as outras (transição, avanço, animações, música,
 * nome, ações…) não herdam — a frase do alcance não fala delas (W18, avancado-05).
 */
const STAGE_KEYS: ReadonlySet<string> = new Set(['objects', 'background', 'overrides', 'removed', 'layout', 'line']);

/** Chaves do LAYOUT que mudam o palco das falas dele (a máquina de escrever, as entradas e o nome, não). */
const LAYOUT_STAGE_KEYS = ['objects', 'slots', 'behavior', 'area', 'gap'] as const;

/** Layouts cujo PALCO mudou entre os dois documentos (inclusive criados e excluídos). */
function stageChangedLayouts(before: EditorDoc, after: EditorDoc): Set<LayoutId> {
  const key = (l: LayoutDef | undefined): string =>
    l ? JSON.stringify(LAYOUT_STAGE_KEYS.map((k) => (l as unknown as Record<string, unknown>)[k] ?? null)) : '∅';
  const out = new Set<LayoutId>();
  const was = new Map((before.project.layouts ?? []).map((l) => [l.id, l] as const));
  const now = new Map((after.project.layouts ?? []).map((l) => [l.id, l] as const));
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(id);
    const b = now.get(id);
    if (a !== b && key(a) !== key(b)) out.add(id);
  }
  return out;
}

function sameObject(a: SceneObject, b: SceneObject): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function sameStage(a: Slide | null, b: Slide | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.objects.length !== b.objects.length) return false;
  if (a.background !== b.background && JSON.stringify(a.background) !== JSON.stringify(b.background)) return false;
  return a.objects.every((o, i) => sameObject(o, b.objects[i] as SceneObject));
}

/** Layout efetivo de cada slide (pela cadeia crua; `null` = nenhum), memoizado na chamada. */
function layoutsOf(doc: EditorDoc): (id: SlideId) => LayoutId | null {
  const memo = new Map<SlideId, LayoutId | null>();
  const of = (id: SlideId, depth: number): LayoutId | null => {
    const hit = memo.get(id);
    if (hit !== undefined) return hit;
    const s = doc.slides[id];
    let out: LayoutId | null = null;
    if (s) {
      if (s.layout !== undefined) out = s.layout;
      else if (s.inherits && depth <= INHERITANCE_MAX_DEPTH) out = of(s.inherits.from, depth + 1);
    }
    memo.set(id, out);
    return out;
  };
  return (id) => of(id, 0);
}

export interface ReachOptions {
  /** Compara sempre o RESOLVIDO de verdade (sem o caminho rápido) — a referência dos testes. */
  readonly full?: boolean;
}

/**
 * O que uma entrada da história mudou além do slide `current` (puro). `null` = nada que conte (projeto
 * sem F5, ou a edição ficou num slide só).
 */
export function reachOf(
  before: EditorDoc,
  after: EditorDoc,
  patches: readonly Patch[],
  current: SlideId | null,
  opts: ReachOptions = {},
): Reach | null {
  if (!usesF5(after) && !usesF5(before)) return null;
  const raw = new Set<SlideId>();
  const lineOnly = new Map<SlideId, boolean>();
  let layouts = false;
  // layouts que a entrada mudou (`null` = não dá para saber quais: todos)
  let layoutIds: Set<LayoutId> | null = new Set<LayoutId>();
  // objetos tocados (`null` = alguma mudança que o caminho rápido não cobre)
  let touched: Set<ObjectId> | null = opts.full ? null : new Set<ObjectId>();
  for (const p of patches) {
    if (p.path[0] === 'slides' && typeof p.path[1] === 'string') {
      // mudança ESTRUTURAL (slide criado, excluído ou trocado inteiro — Nova Fala, excluir a base,
      // Desvincular — ou a herança re-apontada): o próprio comando já diz o que fez (o palco das outras
      // falas é o mesmo a menos dos IDs); esta frase é das EDIÇÕES de objeto
      if (p.path.length === 2 || p.path[2] === 'inherits') return null;
      // W18 (avancado-05): o que NÃO é palco (transição, avanço, animações, música, nome…) não herda: comparar o palco
      // dava "igual" e cada slide gravado virava "Só nesta fala: os N slides que herdam deste continuam como estavam"
      // (Transições › Aplicar a Todos, num projeto sem herança nenhuma)
      if (!STAGE_KEYS.has(String(p.path[2]))) continue;
      raw.add(p.path[1]);
      // W19 (autor-06): o slide gravado SÓ na própria fala (`line`)?
      if (p.path[2] !== 'line') lineOnly.set(p.path[1], false);
      else if (!lineOnly.has(p.path[1])) lineOnly.set(p.path[1], true);
      if (touched) {
        const ids = objectsTouchedBy(before, after, p);
        if (ids) for (const id of ids) touched.add(id);
        else touched = null;
      }
    } else {
      if (p.path[0] === 'project' && (p.path[1] === 'layouts' || p.path.length === 1)) {
        layouts = true;
        const i = p.path[2];
        if (typeof i === 'number' && layoutIds) {
          for (const d of [before, after]) {
            const id = d.project.layouts?.[i]?.id;
            if (id !== undefined) layoutIds.add(id);
          }
        } else layoutIds = null;
      }
      touched = null;
    }
  }
  if (layouts) {
    // W18 (avancado-05): só os layouts cujo PALCO mudou (objetos, vagas, comportamento, área do chat). A máquina de
    // escrever, as entradas e o nome valem para todas as falas do layout e não aparecem no palco: comparar o palco
    // dizia "esta fala não mudou: ela tem valor próprio… Restaurar herança" — e a fala tinha mudado (80 ms/letra)
    const changedLayouts = stageChangedLayouts(before, after);
    if (!changedLayouts.size) layouts = false;
    else layoutIds = layoutIds ? new Set([...layoutIds].filter((id) => changedLayouts.has(id))) : changedLayouts;
    if (layoutIds && !layoutIds.size) layouts = false;
  }
  if (!raw.size && !layouts) return null;
  // W19 (autor-06): o slide (fora o atual) que a entrada gravou SÓ NA PRÓPRIA FALA (`line` — o Substituir Tudo em 1.060
  // falas, o texto de uma página NVL) não é "também vinculado": a fala é dele, o comando já diz o que fez ("1060
  // ocorrências substituídas em 1060 slides"). Antes a barra repetia "Mudou também 1060 slides vinculados" e chamava de
  // "valor próprio" os descendentes deles que não mudaram. Os descendentes que MUDARAM por causa dela (uma página NVL
  // que mostra as falas de antes) continuam na frase.
  const direct = (id: SlideId): boolean => id !== current && raw.has(id) && lineOnly.get(id) === true;
  const candidates = new Set<SlideId>();
  /** Descendentes de um gravado que não é "só a fala" (os únicos que podem ter "valor próprio" na frase). */
  const viaLinked = new Set<SlideId>();
  for (const id of raw) {
    if (!after.slides[id] || !before.slides[id]) continue;
    candidates.add(id);
    for (const d of dependentsOf(after, id)) {
      candidates.add(d);
      if (!direct(id)) viaLinked.add(d);
    }
  }
  if (layouts) {
    // só os slides com um dos layouts mudados (no antes ou no depois)
    const ids = layoutIds;
    const la = layoutsOf(after);
    const lb = layoutsOf(before);
    const uses = (id: SlideId): boolean => {
      if (!ids) return true;
      const x = la(id);
      const y = lb(id);
      return (x !== null && ids.has(x)) || (y !== null && ids.has(y));
    };
    for (const [id, s] of Object.entries(after.slides))
      if (hasF5Fields(s) && uses(id)) {
        candidates.add(id);
        viaLinked.add(id);
      }
  }
  candidates.delete(current ?? '');
  // o slide atual numa edição do layout: se ele não mudou, a barra diz por quê
  const watchCurrent =
    layouts && current !== null && !!before.slides[current] && hasF5Fields(after.slides[current] as Slide);
  if (!candidates.size && !watchCurrent) return null;
  // o "antes" num resolvedor À PARTE (não disputa o cache do editor, que já guarda o "depois")
  const old = createSlideResolver((id) => before.slides[id]);
  const was = (id: SlideId): Slide | null => {
    const s = before.slides[id];
    if (!s) return null;
    if (!hasF5Fields(s)) return s;
    try {
      return old.resolve(before.project, id).slide;
    } catch (e) {
      if (e instanceof InheritanceError) return null;
      throw e;
    }
  };
  const fast = touched;
  /** O palco de `id` é o mesmo antes e depois? (pela cadeia crua quando dá; senão, o resolvido) */
  const same = (id: SlideId): boolean => {
    if (fast) {
      let eq = true;
      let ok = true;
      for (const t of fast) {
        const x = chainObjectKey(before, id, t);
        const y = x === null ? null : chainObjectKey(after, id, t);
        if (x === null || y === null) {
          ok = false;
          break;
        }
        if (x !== y) eq = false;
      }
      if (ok) return eq;
    }
    return sameStage(was(id), viewSlide(after, id));
  };
  const changed: SlideId[] = [];
  const compensated: SlideId[] = [];
  const kept: SlideId[] = [];
  for (const id of candidates) {
    // gravado só na própria fala: é o próprio comando (ver acima) — não entra na frase do alcance
    if (direct(id)) continue;
    if (same(id)) {
      if (raw.has(id)) compensated.push(id);
      else if (viaLinked.has(id)) kept.push(id);
    } else changed.push(id);
  }
  const currentKept = watchCurrent && sameStage(was(current as SlideId), viewSlide(after, current));
  const order = (list: SlideId[]): SlideId[] =>
    list.sort((a, b) => (placeOf(after.project, a)?.number ?? 0) - (placeOf(after.project, b)?.number ?? 0));
  if (!changed.length && !compensated.length && !currentKept) return null;
  const out = { changed: order(changed), compensated: order(compensated), kept: changed.length ? order(kept) : [] };
  return currentKept ? { ...out, currentKept } : out;
}

/**
 * "10–14 e 230–236" (números de slide no capítulo, contando ocultos). W19 (autor-06): slides de capítulos diferentes
 * vão com o título do capítulo ("4–33 (Capítulo 1) e 1–31 (A Travessia)") — antes os números se misturavam ("1–33") e
 * cada capítulo começa no 1.
 */
export function slideRanges(doc: EditorDoc, ids: readonly SlideId[]): string {
  const byChapter = new Map<string, SlideId[]>();
  for (const id of ids) {
    const c = placeOf(doc.project, id)?.chapter;
    if (c === undefined) continue;
    const list = byChapter.get(c);
    if (list) list.push(id);
    else byChapter.set(c, [id]);
  }
  if (byChapter.size <= 1) return numberRanges(doc, ids);
  const parts = doc.project.chapters
    .filter((c) => byChapter.has(c.id))
    .map((c) => `${numberRanges(doc, byChapter.get(c.id) as SlideId[])} (${c.title || c.id})`);
  return `${parts.slice(0, -1).join('; ')} e ${parts.at(-1)}`;
}

function numberRanges(doc: EditorDoc, ids: readonly SlideId[]): string {
  const nums = [...new Set(ids.map((id) => placeOf(doc.project, id)?.number).filter((n): n is number => !!n))].sort(
    (a, b) => a - b,
  );
  const parts: string[] = [];
  for (let i = 0; i < nums.length;) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === (nums[j] as number) + 1) j++;
    parts.push(j > i ? `${nums[i]}–${nums[j]}` : String(nums[i]));
    i = j + 1;
  }
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`;
}

const s = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** A frase da barra (pt-BR) — `null` = nada a dizer. */
export function reachText(doc: EditorDoc, reach: Reach): string | null {
  const { changed, compensated, kept } = reach;
  const mine = reach.currentKept
    ? 'esta fala não mudou: ela (ou uma fala de cima) tem valor próprio, ou a vaga some sozinha nesta fala — Formatar › Herança › Restaurar herança faz ela seguir o layout'
    : '';
  if (changed.length) {
    const n = changed.length;
    let text = `Mudou também ${n} ${s(n, 'slide vinculado', 'slides vinculados')}: ${s(n, 'slide', 'slides')} ${slideRanges(doc, changed)}`;
    if (kept.length) {
      const k = kept.length;
      text += `; ${s(k, 'o slide', 'os slides')} ${slideRanges(doc, kept)} ${s(k, 'tem valor próprio e ficou como estava', 'têm valor próprio e ficaram como estavam')}`;
    }
    if (mine) text += `; ${mine}`;
    return `${text} (Ctrl+Z desfaz).`;
  }
  if (mine) return `Mudou no layout, mas ${mine}.`;
  const n = compensated.length;
  return n === 1
    ? 'Só nesta fala: o slide que herda deste continua como estava.'
    : `Só nesta fala: os ${n} slides que herdam deste continuam como estavam.`;
}
