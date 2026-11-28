/**
 * BLOCOS DE FALAS da faixa de miniaturas (dono: V09 — docs/PLANO_F5.md, V09; docs/EDITOR.md §3.3 e §12.3). PURO
 * (sem DOM, React ou Node): o que a camada da faixa (`blocks.strip.tsx`), os comandos
 * (`commands-ui/blocks.commands.ts`) e os testes usam.
 *
 * - **Família / cena**: a base (um slide de quem outros herdam) e TODOS os que herdam dela, direta ou
 *   indiretamente — a RAIZ da cadeia de herança é a cena (`inheritanceChain` do formato; quem herda e de quem vem
 *   pelo formato e pelo slide visto — nenhuma regra de herança é refeita aqui).
 * - **Bloco** = a regra do PLANO (V09): por família/cena — a base + o trecho CONTÍGUO dos dependentes (falas ADV
 *   irmãs, passos de movimento, a cadeia depois de um passo), dentro de uma seção, com 2 ou mais slides. Em
 *   **NVL/chat o bloco é a PÁGINA**: uma fala que começa página nova (`line.clear` ou troca de layout, confirmada
 *   pelo resolvedor — `ResolvedSlide.lines[0]` é ela) começa outro bloco. Uma 2ª conversa da mesma base, mais
 *   adiante na faixa (com outro slide no meio), é outro bloco (sem a base). Outra cena colada na anterior é OUTRO
 *   bloco — com UMA exceção, o caso da COMPACTAÇÃO (`continuesScene`): a V07a cria uma base nova a cada troca de
 *   palco (o PowerPoint trocava de slide a cada sprite ou caixa que mudava — no ep1 do SUB são 120 famílias, 52
 *   coladas na anterior); a cena seguinte junta-se ao bloco quando os dois slides da junção vieram de slides
 *   SEGUIDOS do mesmo arquivo importado (`origin`) e mostram o MESMO fundo (o fundo do slide e a imagem de tela
 *   cheia de baixo) — a mesma cena do jogo original, no mesmo lugar. Cenas escritas no editor (sem `origin`) nunca
 *   se juntam; NVL/chat nunca se junta a uma vizinha.
 * - **Selos**: "vinculada a N" (N = o número do slide de onde ela herda) e "base de N" (N = quantos herdam dela).
 * - **Família para o realce**: selecionar um slide da cena (a base inclusive) realça a cena inteira.
 * - **Recolher**: um bloco recolhido vira UMA linha `custom` no lugar das linhas dos slides dele
 *   (`collapseRows`); a faixa continua dona da rolagem, do arrastar e de seguir o ativo (`thumbnails/ext.ts`).
 *
 * Custos: `blocksOf` é O(slides) por versão de `doc.slides` (memoizado) — resolve só onde a cena troca (os dois
 * lados, e só quando vieram de slides seguidos do original) e as falas candidatas a página nova
 * (`line.clear`/`layout` próprio), nunca a família inteira; o título, a contagem de falas e os selos são calculados
 * só para as linhas montadas (e memoizados por bloco).
 */
import {
  inheritanceChain,
  isLinkedSlide,
  STAGE_DEFAULT,
  type ChapterId,
  type SceneObject,
  type SectionId,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { isFullyLoaded, placeOf, type EditorDoc } from '../../doc/model.ts';
import { dependentsOf, hasDependents, resolvedOf, viewSlide } from '../../doc/slide-view.ts';
import type { StripBadge } from '../ext.ts';
import type { CustomRow, RowMetrics, ThumbRow } from '../virtual.ts';

/** ID da camada da faixa que desenha os blocos (e das linhas `custom` dela). */
export const BLOCKS_LAYER = 'blocks.families';

/** Menor bloco: 2 slides (um slide sozinho continua uma linha comum, com o selo). */
export const MIN_BLOCK_SLIDES = 2;

/** Um bloco de falas da faixa. */
export interface LineBlock {
  /** Chave estável (lembrada ao recolher): o ID do 1º slide do bloco. */
  readonly key: string;
  readonly chapter: ChapterId;
  readonly section: SectionId;
  /** Posição, na seção, do 1º slide (o destino do arrastar de uma linha `custom`). */
  readonly index: number;
  /** Slides do bloco, contíguos e na ordem da seção. */
  readonly slides: readonly SlideId[];
  /** A cena (raiz da cadeia de herança) do 1º slide do bloco. */
  readonly root: SlideId;
  /**
   * As cenas do bloco, na ordem: UMA, a menos do caso da compactação (`continuesScene` — as bases que a V07a criou
   * na mesma cena do original, coladas).
   */
  readonly scenes: readonly SlideId[];
  /** O bloco é uma PÁGINA de NVL/chat. */
  readonly page: boolean;
}

export interface BlockIndex {
  readonly blocks: readonly LineBlock[];
  /** Bloco pelo 1º slide (= `key`). */
  readonly byHead: ReadonlyMap<SlideId, LineBlock>;
  /** Bloco de cada slide que está num bloco. */
  readonly bySlide: ReadonlyMap<SlideId, LineBlock>;
  /** O projeto tem algum slide vinculado (sem nenhum, a camada não faz nada). */
  readonly linked: boolean;
}

const EMPTY_INDEX: BlockIndex = Object.freeze({
  blocks: Object.freeze([]) as readonly LineBlock[],
  byHead: new Map(),
  bySlide: new Map(),
  linked: false,
});

const linkedMemo = new WeakMap<object, boolean>();

/**
 * O documento tem algum slide vinculado? (memoizado por `doc.slides`; percorre as listas das seções — mais barato que
 * enumerar as chaves do mapa — e para no 1º vinculado)
 */
export function hasLinkedSlides(doc: EditorDoc): boolean {
  let v = linkedMemo.get(doc.slides);
  if (v === undefined) {
    v = anyLinked(doc);
    linkedMemo.set(doc.slides, v);
  }
  return v;
}

function anyLinked(doc: EditorDoc): boolean {
  const slides = doc.slides;
  for (const c of doc.project.chapters) {
    for (const sec of c.sections) {
      for (const id of sec.slides) {
        const s = slides[id];
        if (s && isLinkedSlide(s)) return true;
      }
    }
  }
  return false;
}

const lookupOf =
  (doc: EditorDoc) =>
  (id: SlideId): Slide | undefined =>
    doc.slides[id];

/** A cena (raiz da cadeia) de um slide carregado; com a cadeia quebrada, o último slide que existe. */
export function sceneOf(doc: EditorDoc, id: SlideId): SlideId {
  const chain = inheritanceChain(id, lookupOf(doc));
  return chain.ids[chain.ids.length - 1] ?? id;
}

/** O slide é de uma família (vinculado, ou base de alguém)? */
export function inFamily(doc: EditorDoc, id: SlideId): boolean {
  const raw = doc.slides[id];
  return !!raw && (isLinkedSlide(raw) || hasDependents(doc, id));
}

const PAGE_BEHAVIORS = new Set(['nvl', 'chat']);

/** O slide mostra uma página de NVL/chat (alguma fala acumulada)? */
function onPage(doc: EditorDoc, id: SlideId): boolean {
  const r = resolvedOf(doc, id);
  return !!r && PAGE_BEHAVIORS.has(r.behavior ?? '') && r.lines.length > 0;
}

/** O slide é de NVL/chat (o comportamento do layout da cadeia, pelo resolvedor — com ou sem fala)? */
function pageScene(doc: EditorDoc, id: SlideId): boolean {
  return PAGE_BEHAVIORS.has(resolvedOf(doc, id)?.behavior ?? '');
}

/**
 * `id` começa uma página NOVA de NVL/chat (pelo resolvedor: a 1ª fala da página é a dele). Só são candidatos os
 * slides com `line.clear` ou com `layout` próprio (a página acumula "enquanto o layout é o mesmo" — FORMATO
 * §5.3.3); os outros continuam a página de cima ou são a 1ª da cena — e assim só eles são resolvidos aqui.
 */
function startsPage(doc: EditorDoc, id: SlideId): boolean {
  const raw = doc.slides[id];
  if (!raw || (raw.line?.clear !== true && raw.layout === undefined)) return false;
  const r = resolvedOf(doc, id);
  return !!r && PAGE_BEHAVIORS.has(r.behavior ?? '') && r.lines[0]?.slide === id;
}

/** Fração do palco (largura e altura) a partir da qual uma imagem é "de tela cheia" — o fundo da cena. */
export const BACKDROP_COVER = 0.9;

/**
 * O FUNDO de uma cena: o preenchimento (`background`) e a imagem de tela cheia (≥ 90 % do palco, não oculta) mais de
 * baixo da BASE (a raiz da cadeia — slide sem herança: o cru é o palco dela, sem precisar resolver) — o lugar da
 * cena. Duas cenas no mesmo lugar têm o mesmo fundo; um corte/troca de cenário muda um dos dois. Na compactação toda
 * a família tem o palco da base fora do kit de fala (é a regra da V07a), então o fundo da base é o de cada fala dela.
 */
export function backdropOf(doc: EditorDoc, scene: SlideId): string | null {
  const base = doc.slides[scene];
  return base ? rawBackdrop(doc, base) : null;
}

/** O fundo do slide CRU (o preenchimento + a imagem visível de tela cheia mais de baixo). */
function rawBackdrop(doc: EditorDoc, slide: Slide): string {
  const stage = doc.project.stage ?? STAGE_DEFAULT;
  let image = '';
  for (const o of slide.objects) {
    if (o.kind === 'image' && !o.hidden && o.w >= stage.w * BACKDROP_COVER && o.h >= stage.h * BACKDROP_COVER) {
      image = o.image.asset;
      break;
    }
  }
  return `${JSON.stringify(slide.background ?? null)}|${image}`;
}

/** `b` veio do slide SEGUINTE a `a` no mesmo arquivo importado (`origin`: o arquivo e a posição contando ocultos)? */
export function followsInOriginal(a: Slide | undefined, b: Slide | undefined): boolean {
  const oa = a?.origin;
  const ob = b?.origin;
  return !!oa && !!ob && oa.file === ob.file && ob.index === oa.index + 1;
}

/**
 * A cena de `id` CONTINUA a cena de `prev` (o slide de cima, de outra cena) no mesmo bloco? Só no caso da
 * COMPACTAÇÃO: os dois vieram de slides seguidos do mesmo arquivo importado e as duas cenas têm o mesmo fundo
 * (`backdropOf` das bases) — a V07a criou uma base nova porque um sprite ou a caixa mudou, mas é a mesma cena do jogo
 * original. Cenas escritas no editor (sem `origin`) nunca continuam a vizinha. Nada é resolvido aqui.
 */
export function continuesScene(doc: EditorDoc, prev: SlideId, id: SlideId): boolean {
  return joinsScenes(doc, prev, id, sceneOf(doc, prev), sceneOf(doc, id));
}

/** `continuesScene` com as cenas já achadas (o cálculo dos blocos as tem). */
function joinsScenes(doc: EditorDoc, prev: SlideId, id: SlideId, prevScene: SlideId, scene: SlideId): boolean {
  if (!followsInOriginal(doc.slides[prev], doc.slides[id])) return false;
  const a = backdropOf(doc, prevScene);
  return a !== null && a === backdropOf(doc, scene);
}

interface IndexMemo {
  readonly chapters: unknown;
  readonly layouts: unknown;
  readonly stage: unknown;
  readonly slides: EditorDoc['slides'];
  readonly index: BlockIndex;
}

const indexMemo = new WeakMap<object, IndexMemo>();
/** O último índice calculado (a versão anterior do documento aberto): uma edição que não mexe nos blocos o reaproveita. */
let lastMemo: IndexMemo | null = null;

const sameContext = (m: IndexMemo, doc: EditorDoc): boolean =>
  m.chapters === doc.project.chapters && m.layouts === doc.project.layouts && m.stage === doc.project.stage;

/** De quem o slide herda DIRETO (`null` = de ninguém), sem olhar outro slide. */
function directBase(s: Slide): SlideId | null {
  if (!isLinkedSlide(s)) return null;
  return inheritanceChain(s.id, (x) => (x === s.id ? s : undefined)).missing ?? null;
}

/** O que, num slide, decide os blocos: a herança direta, o layout, a fala e a página nova, a origem e o fundo. */
function sameForBlocks(doc: EditorDoc, a: Slide, b: Slide): boolean {
  return (
    directBase(a) === directBase(b) &&
    a.layout === b.layout &&
    !!a.line === !!b.line &&
    (a.line?.clear === true) === (b.line?.clear === true) &&
    a.origin?.file === b.origin?.file &&
    a.origin?.index === b.origin?.index &&
    rawBackdrop(doc, a) === rawBackdrop(doc, b)
  );
}

/** Os slides de `doc` diferem dos `old` só no que não decide os blocos (texto, pose, notas…)? */
function sameShape(doc: EditorDoc, old: EditorDoc['slides']): boolean {
  // a MESMA ordem (`sameContext`: `project.chapters` igual) = os mesmos slides nas seções; percorrer as listas da
  // ordem é mais barato que enumerar as chaves do mapa (2.473 no SUB). Um slide que chegou (seção carregando) ou saiu
  // aparece como `undefined` de um dos lados.
  const now = doc.slides;
  for (const c of doc.project.chapters) {
    for (const sec of c.sections) {
      for (const id of sec.slides) {
        const a = old[id];
        const b = now[id];
        if (a === b) continue;
        if (!a || !b || !sameForBlocks(doc, a, b)) return false;
      }
    }
  }
  return true;
}

/**
 * Os blocos de falas do documento (todas as seções carregadas), memoizados por `doc.slides` + a ordem
 * (`project.chapters`) + os layouts (o comportamento NVL/chat decide a página) + o palco (o fundo de tela cheia). Uma
 * edição que só muda o que não decide os blocos (texto, pose, notas, animação… — `sameForBlocks`) reaproveita o índice
 * da versão anterior (O(slides) de comparações por referência, nada resolvido): mover um objeto não recalcula os blocos.
 */
export function blocksOf(doc: EditorDoc): BlockIndex {
  const hit = indexMemo.get(doc.slides);
  if (hit && sameContext(hit, doc)) {
    // a versão de agora (desfazer volta a uma versão já vista): a próxima edição compara com ela
    lastMemo = hit;
    return hit.index;
  }
  const prev = lastMemo;
  const index = prev && sameContext(prev, doc) && sameShape(doc, prev.slides) ? prev.index : computeBlocks(doc);
  const memo: IndexMemo = {
    chapters: doc.project.chapters,
    layouts: doc.project.layouts,
    stage: doc.project.stage,
    slides: doc.slides,
    index,
  };
  indexMemo.set(doc.slides, memo);
  lastMemo = memo;
  return index;
}

function computeBlocks(doc: EditorDoc): BlockIndex {
  if (!hasLinkedSlides(doc)) return EMPTY_INDEX;
  // sem layout NVL/chat no projeto (os importados compactados: a V07a só propõe ADV) não há página: nada a resolver
  const pages = (doc.project.layouts ?? []).some((l) => PAGE_BEHAVIORS.has(l.behavior ?? ''));
  // a cena de cada slide UMA vez por cálculo: todos os da cadeia têm a mesma raiz (páginas NVL de 64 saltos: O(n))
  const sceneById = new Map<SlideId, SlideId>();
  const lookup = lookupOf(doc);
  const sceneMemo = (id: SlideId): SlideId => {
    const hit = sceneById.get(id);
    if (hit !== undefined) return hit;
    const chain = inheritanceChain(id, lookup);
    const root = chain.ids[chain.ids.length - 1] ?? id;
    for (const x of chain.ids) sceneById.set(x, root);
    return root;
  };
  const blocks: LineBlock[] = [];
  const byHead = new Map<SlideId, LineBlock>();
  const bySlide = new Map<SlideId, LineBlock>();
  for (const c of doc.project.chapters) {
    for (const s of c.sections) {
      let run: SlideId[] = [];
      let scenes: SlideId[] = [];
      let runStart = 0;
      const flush = (): void => {
        const first = run[0];
        if (run.length >= MIN_BLOCK_SLIDES && first !== undefined) {
          const b: LineBlock = Object.freeze({
            key: first,
            chapter: c.id,
            section: s.id,
            index: runStart,
            slides: Object.freeze(run),
            root: scenes[0] as SlideId,
            scenes: Object.freeze(scenes),
            page: pages && pageScene(doc, first),
          });
          blocks.push(b);
          byHead.set(b.key, b);
          for (const id of run) bySlide.set(id, b);
        }
        run = [];
        scenes = [];
      };
      s.slides.forEach((id, i) => {
        const scene = doc.slides[id] && inFamily(doc, id) ? sceneMemo(id) : null;
        if (scene === null) {
          flush();
          return;
        }
        const prev = run[run.length - 1];
        const prevScene = scenes[scenes.length - 1];
        // mesma cena: só a página nova de NVL/chat corta; outra cena colada: outro bloco, a menos do caso da
        // compactação (a mesma cena do original — `continuesScene`), e nunca com NVL/chat de um dos lados
        const split =
          prev === undefined ||
          (scene === prevScene
            ? pages && startsPage(doc, id) && onPage(doc, prev)
            : (pages && (pageScene(doc, prev) || pageScene(doc, id))) ||
              !joinsScenes(doc, prev, id, prevScene as SlideId, scene));
        if (split) {
          flush();
          run = [id];
          scenes = [scene];
          runStart = i;
          return;
        }
        run.push(id);
        if (scene !== prevScene) scenes.push(scene);
      });
      flush();
    }
  }
  return Object.freeze({ blocks: Object.freeze(blocks), byHead, bySlide, linked: true });
}

// ---------------------------------------------------------------------------
// Família (realce)
// ---------------------------------------------------------------------------

export interface Family {
  /** A cena (raiz). */
  readonly root: SlideId;
  /** De quem o slide pedido herda direto (`null` = ele é a raiz). */
  readonly base: SlideId | null;
  /** A cena e todos os que herdam dela. */
  readonly members: ReadonlySet<SlideId>;
}

const familyMemo = new WeakMap<object, Map<SlideId, ReadonlySet<SlideId>>>();

/** A família (cena) de `id` — `null` se ele não herda de ninguém nem tem quem herde dele. */
export function familyOf(doc: EditorDoc, id: SlideId | null | undefined): Family | null {
  if (!id || !inFamily(doc, id)) return null;
  const chain = inheritanceChain(id, lookupOf(doc));
  const root = chain.ids[chain.ids.length - 1] ?? id;
  let byRoot = familyMemo.get(doc.slides);
  if (!byRoot) familyMemo.set(doc.slides, (byRoot = new Map()));
  let members = byRoot.get(root);
  if (!members) byRoot.set(root, (members = new Set([root, ...dependentsOf(doc, root)])));
  return { root, base: chain.ids[1] ?? (chain.missing && chain.missing !== id ? chain.missing : null), members };
}

// ---------------------------------------------------------------------------
// Selos ("vinculada a N" / "base de N")
// ---------------------------------------------------------------------------

/** "12" no mesmo capítulo; "ep1 · 12" noutro. */
function numberLabel(doc: EditorDoc, id: SlideId, from: SlideId): string | null {
  const p = placeOf(doc.project, id);
  if (!p) return null;
  const here = placeOf(doc.project, from);
  if (here && here.chapter !== p.chapter) {
    const title = doc.project.chapters[p.ci]?.title?.trim() || p.chapter;
    return `${title} · ${p.number}`;
  }
  return String(p.number);
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * O selo de um slide: vinculado → "vinculada a N" (o slide de onde herda); base sem herança → "base de N" (todos
 * os que herdam dela); fora de família → `null`. Cadeia quebrada: aviso.
 */
export function linkBadge(doc: EditorDoc, id: SlideId): StripBadge | null {
  const raw = doc.slides[id];
  if (!raw) return null;
  if (isLinkedSlide(raw)) {
    const chain = inheritanceChain(id, lookupOf(doc));
    const deps = hasDependents(doc, id) ? dependentsOf(doc, id).length : 0;
    const also = deps ? ` Também é a base de ${plural(deps, 'slide vinculado', 'slides vinculados')}.` : '';
    if (chain.cycle || chain.tooDeep) {
      return {
        label: 'vínculo com problema',
        tip: `A cadeia de herança deste slide ${chain.cycle ? 'volta para ela mesma' : 'passa de 64 saltos'}: o palco mostra só os objetos próprios. Verificar (Jogo) mostra onde.`,
        tone: 'warning',
      };
    }
    const base = chain.ids[1];
    if (base === undefined) {
      const loading = !isFullyLoaded(doc);
      return loading
        ? { label: 'vinculada', tip: `Vinculada a um slide que ainda está carregando.${also}`, tone: 'neutral' }
        : {
            label: 'vinculada a ?',
            tip: `A base deste slide não existe mais: o palco mostra só os objetos próprios. Verificar (Jogo) mostra onde.${also}`,
            tone: 'warning',
          };
    }
    const n = numberLabel(doc, base, id) ?? '?';
    return {
      label: `vinculada a ${n}`,
      tip: `Vinculada ao slide ${n}: herda o palco dele (mudar o slide ${n} muda este, menos o que este tem de próprio).${also}`,
      tone: 'neutral',
    };
  }
  if (!hasDependents(doc, id)) return null;
  const n = dependentsOf(doc, id).length;
  return {
    label: `base de ${n}`,
    tip: `Base de ${plural(n, 'slide vinculado', 'slides vinculados')}: o palco deste slide aparece neles (mudar aqui muda todos, menos o que cada um tem de próprio). Clique para realçar a família.`,
    tone: 'brand',
  };
}

// ---------------------------------------------------------------------------
// Título e números de um bloco
// ---------------------------------------------------------------------------

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

function bodyText(body: TextBody | undefined): string {
  return body ? body.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join(' ') : '';
}

/**
 * Texto do 1º objeto VISÍVEL com o papel (`text.role`) no slide visto (a Fala v0 — caixa e etiqueta marcadas; a
 * vaga de um layout sem fala está oculta, com o texto modelo, e não conta).
 */
function roleText(slide: Slide, role: 'dialogue' | 'speaker'): string {
  let found = '';
  const visit = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      if (found) return;
      if (o.hidden) continue;
      if (o.kind === 'shape' && o.text?.role === role) {
        const t = oneLine(bodyText(o.text));
        if (t) found = t;
      } else if (o.kind === 'group') visit(o.children);
    }
  };
  visit(slide.objects);
  return found;
}

/**
 * A FALA de um slide, "Nome: fala" — a `line` (resolvida: o nome mostrado, "???" inclusive) ou, sem ela, a caixa
 * da Fala v0 no slide visto (a compactação deixa a caixa como objeto quando a formatação não cabe em `LineRun`).
 * `''` = o slide não tem fala.
 */
export function lineLabel(doc: EditorDoc, id: SlideId): string {
  if (doc.slides[id]?.line) {
    const line = resolvedOf(doc, id)?.line;
    const text = line ? oneLine(line.text) : '';
    if (text) return line?.name ? `${oneLine(line.name)}: ${text}` : text;
  }
  const view = viewSlide(doc, id);
  const text = view ? roleText(view, 'dialogue') : '';
  if (!text) return '';
  const name = view ? roleText(view, 'speaker') : '';
  return name ? `${name}: ${text}` : text;
}

/** O slide tem fala: `line` (mesmo ainda vazia — a Nova Fala recém-criada) ou texto na caixa da Fala v0. */
export function hasLine(doc: EditorDoc, id: SlideId): boolean {
  return !!doc.slides[id]?.line || lineLabel(doc, id) !== '';
}

const linesMemo = new WeakMap<LineBlock, { slides: EditorDoc['slides']; n: number }>();

/**
 * Quantos slides do bloco têm fala (`hasLine`) — só para as linhas montadas (memoizado por bloco e versão dos slides:
 * o mesmo bloco atravessa as edições que não o mudam, e a fala pode ter mudado).
 */
export function blockLines(doc: EditorDoc, block: LineBlock): number {
  const hit = linesMemo.get(block);
  if (hit && hit.slides === doc.slides) return hit.n;
  let n = 0;
  for (const id of block.slides) if (hasLine(doc, id)) n++;
  linesMemo.set(block, { slides: doc.slides, n });
  return n;
}

/** 1º texto do slide visto (ordem de desenho). */
function anyText(slide: Slide): string {
  let found = '';
  const visit = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      if (found) return;
      if (o.kind === 'shape') {
        const t = oneLine(bodyText(o.text));
        if (t) found = t;
      } else if (o.kind === 'group') visit(o.children);
    }
  };
  visit(slide.objects);
  return found;
}

/** Quantos slides do bloco olhar até achar a 1ª fala (o título nunca percorre um bloco de 800). */
const TITLE_LOOKAHEAD = 12;

/**
 * Título do bloco = a 1ª FALA dele na ordem, "Nome: fala" (`lineLabel`: a `line` ou a caixa da Fala v0, as duas
 * fontes testadas slide a slide); sem fala, o 1º texto do 1º slide.
 */
export function blockTitle(doc: EditorDoc, block: Pick<LineBlock, 'slides'>): string {
  for (const id of block.slides.slice(0, TITLE_LOOKAHEAD)) {
    const label = lineLabel(doc, id);
    if (label) return label;
  }
  const head = block.slides[0] ? viewSlide(doc, block.slides[0]) : null;
  return (head && anyText(head)) || 'Sem fala';
}

/** Números (no capítulo) do 1º e do último slide do bloco. */
export function blockNumbers(doc: EditorDoc, block: Pick<LineBlock, 'slides'>): { first: number; last: number } {
  const a = block.slides[0] ? placeOf(doc.project, block.slides[0]) : null;
  const b = block.slides.length ? placeOf(doc.project, block.slides[block.slides.length - 1] as SlideId) : null;
  return { first: a?.number ?? 0, last: b?.number ?? a?.number ?? 0 };
}

/** "12 falas" (+ "e 2 slides sem fala" quando o bloco tem passos de movimento ou slides sem fala). */
export function blockCount(doc: EditorDoc, block: LineBlock): string {
  const lines = blockLines(doc, block);
  const rest = block.slides.length - lines;
  if (!lines) return plural(rest, 'slide sem fala', 'slides sem fala');
  return rest > 0
    ? `${plural(lines, 'fala', 'falas')} e ${plural(rest, 'slide sem fala', 'slides sem fala')}`
    : plural(lines, 'fala', 'falas');
}

/** O rótulo CURTO do bloco recolhido ("12 falas"; "39 slides · 32 falas" com slides sem fala) — cabe na moldura. */
export function blockChip(doc: EditorDoc, block: LineBlock): string {
  const lines = blockLines(doc, block);
  if (!lines) return plural(block.slides.length, 'slide', 'slides');
  return lines === block.slides.length
    ? plural(lines, 'fala', 'falas')
    : `${block.slides.length} slides · ${plural(lines, 'fala', 'falas')}`;
}

// ---------------------------------------------------------------------------
// Linhas da faixa (recolher) e onde cada bloco está desenhado
// ---------------------------------------------------------------------------

/** Altura da linha de um bloco recolhido: a de um slide com legenda (a legenda é o título). */
export function blockRowHeight(m: RowMetrics): number {
  return m.slide + m.caption;
}

/** Os dados da linha `custom` de um bloco recolhido. */
export function blockOfRow(row: ThumbRow): LineBlock | null {
  return row.kind === 'custom' && row.layer === BLOCKS_LAYER ? (row.data as LineBlock) : null;
}

/**
 * O bloco está RECOLHIDO? O estado é por SLIDE (`collapsed` = os slides dos blocos recolhidos — `state.ts`): o
 * bloco está recolhido quando algum slide dele está na lista. Assim o estado acompanha o bloco quando ele muda de
 * cabeça — soltar um bloco recolhido colado noutro (a junção da compactação), excluir ou promover a base, desfazer —
 * em vez de depender do 1º slide (a lista antiga, só com as cabeças, continua valendo).
 */
export function isBlockCollapsed(block: Pick<LineBlock, 'slides'>, collapsed: ReadonlySet<string>): boolean {
  if (!collapsed.size) return false;
  for (const id of block.slides) if (collapsed.has(id)) return true;
  return false;
}

const keysMemo = new WeakMap<BlockIndex, { set: ReadonlySet<string>; keys: ReadonlySet<string> }>();
const NO_KEYS: ReadonlySet<string> = new Set();

/** As chaves (`LineBlock.key`) dos blocos recolhidos — memoizado por índice + lista (referências estáveis). */
export function collapsedKeys(index: BlockIndex, collapsed: ReadonlySet<string>): ReadonlySet<string> {
  if (!collapsed.size || !index.blocks.length) return NO_KEYS;
  const hit = keysMemo.get(index);
  if (hit && hit.set === collapsed) return hit.keys;
  const keys = new Set<string>();
  for (const b of index.blocks) if (isBlockCollapsed(b, collapsed)) keys.add(b.key);
  const out = keys.size ? keys : NO_KEYS;
  keysMemo.set(index, { set: collapsed, keys: out });
  return out;
}

/**
 * As linhas da faixa com os blocos RECOLHIDOS (`collapsed` = os slides deles, `isBlockCollapsed`) trocados por UMA
 * linha `custom` cada — no lugar das linhas dos slides do bloco (o bloco só é trocado quando TODOS os slides dele
 * estão em linhas seguidas: seção recolhida, ou outra camada que já reescreveu, ficam como estão). Sem nada
 * recolhido devolve a MESMA lista.
 */
export function collapseRows(
  rows: readonly ThumbRow[],
  index: BlockIndex,
  collapsed: ReadonlySet<string>,
  m: RowMetrics,
): readonly ThumbRow[] {
  const keys = collapsedKeys(index, collapsed);
  if (!keys.size) return rows;
  let out: ThumbRow[] | null = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as ThumbRow;
    const b = r.kind === 'slide' ? index.byHead.get(r.slide) : undefined;
    if (b && r.kind === 'slide' && keys.has(b.key) && b.section === r.section && b.chapter === r.chapter) {
      let ok = i + b.slides.length <= rows.length;
      for (let k = 0; ok && k < b.slides.length; k++) {
        const x = rows[i + k] as ThumbRow;
        ok = x.kind === 'slide' && x.slide === b.slides[k];
      }
      if (ok) {
        out ??= rows.slice(0, i);
        const row: CustomRow = {
          kind: 'custom',
          key: `block:${b.key}`,
          layer: BLOCKS_LAYER,
          chapter: b.chapter,
          section: b.section,
          index: b.index,
          slides: b.slides,
          height: blockRowHeight(m),
          data: b,
        };
        out.push(row);
        i += b.slides.length - 1;
        continue;
      }
    }
    out?.push(r);
  }
  return out ?? rows;
}

/** Onde um bloco está desenhado na faixa (px do conteúdo). */
export interface BlockSpan {
  readonly block: LineBlock;
  readonly collapsed: boolean;
  /** Linhas `[first, last]` e o topo/fim (px). */
  readonly first: number;
  readonly last: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Os blocos nas linhas JÁ reescritas (recolhido = a linha `custom`; aberto = as linhas dos slides), na ordem da
 * faixa. Bloco com algum slide fora das linhas (seção recolhida) não aparece.
 */
export function blockSpans(rows: readonly ThumbRow[], offsets: readonly number[], index: BlockIndex): BlockSpan[] {
  const out: BlockSpan[] = [];
  if (!index.blocks.length) return out;
  let cur: { block: LineBlock; first: number; last: number; seen: number } | null = null;
  const close = (): void => {
    if (cur && cur.seen === cur.block.slides.length) {
      const lastRow = rows[cur.last] as ThumbRow;
      out.push({
        block: cur.block,
        collapsed: false,
        first: cur.first,
        last: cur.last,
        top: offsets[cur.first] ?? 0,
        bottom: (offsets[cur.last] ?? 0) + lastRow.height,
      });
    }
    cur = null;
  };
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as ThumbRow;
    const own = blockOfRow(r);
    if (own) {
      close();
      out.push({
        block: own,
        collapsed: true,
        first: i,
        last: i,
        top: offsets[i] ?? 0,
        bottom: (offsets[i] ?? 0) + r.height,
      });
      continue;
    }
    const b = r.kind === 'slide' ? index.bySlide.get(r.slide) : undefined;
    if (!b) {
      close();
      continue;
    }
    if (cur && cur.block === b && cur.last === i - 1) {
      cur.last = i;
      cur.seen++;
    } else {
      close();
      cur = { block: b, first: i, last: i, seen: 1 };
    }
  }
  close();
  return out;
}

/** Os trechos que cruzam `[top, bottom)` (busca binária: `spans` está na ordem da faixa). */
export function visibleBlockSpans(spans: readonly BlockSpan[], top: number, bottom: number): BlockSpan[] {
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((spans[mid] as BlockSpan).bottom <= top) lo = mid + 1;
    else hi = mid;
  }
  const out: BlockSpan[] = [];
  for (let i = lo; i < spans.length; i++) {
    const s = spans[i] as BlockSpan;
    if (s.top >= bottom) break;
    out.push(s);
  }
  return out;
}
