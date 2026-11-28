/**
 * F8.16 — os avisos novos do Verificar que leem o GRAFO de fluxo (a análise de `graph.ts`, montada uma vez):
 *
 * - `flow.inescapableLoop` (aviso; o lado do Verificar do PE10): ciclo de slides alcançável que, depois de uma volta,
 *   não leva a nenhum slide fora dele. A saída que só vale enquanto um slide DO CICLO não foi visitado (`if
 *   visited(X)` com X no ciclo, no ramo "não visitado") não conta: depois da 1ª volta ela nunca mais vale — é o laço
 *   do PE10 (o menu preso só ao último ramo de um `@se/@senao`; a caixa do outro ramo segue para o destino da 1ª opção
 *   e volta). Componentes fortemente conexos (Tarjan, iterativo) refinados: num componente C, as arestas bloqueadas
 *   com "todo slide de C visitado" saem; se C continua conexo e sem saída, avisa; senão, repete nos pedaços.
 * - `vn.inheritsUnreached` (aviso): o pai da herança (`inherits.from`) não leva ao slide por nenhum caminho.
 * - `asset.branchOnly` (info): tela cheia que só aparece em ramos — toda ida até ela passa por UMA escolha (a aresta
 *   do item vira um nó virtual e o dominador dele é a escolha que a libera; Cooper–Harvey–Kennedy).
 * - `chapter.endsAtTitle` (info; pedido adiado da W19): capítulo de história cujo fim volta à tela de título e que tem
 *   um próximo capítulo de história, sem nenhuma navegação para outro capítulo.
 *
 * PURO (sem Node/DOM), como o resto do pacote.
 */
import {
  childActionLists,
  isNavigationAction,
  lastChapterEndOf,
  worldBounds,
  type Action,
  type AssetId,
  type ExprAst,
  type ObjectId,
  type Rect,
  type SceneObject,
  type Slide,
  type SlideId,
  forEachObject,
  tryParseExpr,
} from '@vnbobo/format';
import { collectActionLists, outcomeAllowed } from './actions.ts';
import { VERIFY_CONFIG, VERIFY_CODES } from './config.ts';
import { isExitEdge, type FlowAnalysis } from './graph.ts';
import { chapterOf, isOverlaySlide, type ProjectModel } from './model.ts';
import type { FlowEdge, VerifyCode, VerifyIssue } from './types.ts';

function issue(
  code: VerifyCode,
  message: string,
  at: { slideId?: SlideId; objectId?: ObjectId } = {},
  severity = VERIFY_CODES[code].severity,
): VerifyIssue {
  return {
    code,
    severity,
    message,
    ...(at.slideId !== undefined ? { slideId: at.slideId } : {}),
    ...(at.objectId !== undefined ? { objectId: at.objectId } : {}),
  };
}

function listIds(ids: readonly string[]): string {
  const max = VERIFY_CONFIG.maxListedInMessage;
  return ids.length <= max ? ids.join(', ') : `${ids.slice(0, max).join(', ')} e mais ${ids.length - max}`;
}

const isSlide = (to: FlowEdge['to']): to is SlideId => to !== 'endShow' && to !== 'dynamic';

// ---------------------------------------------------------------------------------------------------------------
// Componentes fortemente conexos (Tarjan iterativo: projetos de 10 mil slides estouram a pilha recursiva)
// ---------------------------------------------------------------------------------------------------------------

/** Componentes fortemente conexos de `nodes` com as arestas de `succ` (só destinos dentro de `nodes`). */
export function stronglyConnected(nodes: readonly SlideId[], succ: (n: SlideId) => readonly SlideId[]): SlideId[][] {
  const inSet = new Set(nodes);
  const index = new Map<SlideId, number>();
  const low = new Map<SlideId, number>();
  const onStack = new Set<SlideId>();
  const stack: SlideId[] = [];
  const out: SlideId[][] = [];
  let next = 0;
  for (const root of nodes) {
    if (index.has(root)) continue;
    const work: { n: SlideId; it: number; s: readonly SlideId[] }[] = [];
    const push = (n: SlideId): void => {
      index.set(n, next);
      low.set(n, next);
      next++;
      stack.push(n);
      onStack.add(n);
      work.push({ n, it: 0, s: succ(n).filter((m) => inSet.has(m)) });
    };
    push(root);
    while (work.length > 0) {
      const top = work[work.length - 1] as (typeof work)[number];
      if (top.it < top.s.length) {
        const m = top.s[top.it++] as SlideId;
        if (!index.has(m)) push(m);
        else if (onStack.has(m)) low.set(top.n, Math.min(low.get(top.n) as number, index.get(m) as number));
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.n, Math.min(low.get(parent.n) as number, low.get(top.n) as number));
      if (low.get(top.n) === index.get(top.n)) {
        const comp: SlideId[] = [];
        let m: SlideId;
        do {
          m = stack.pop() as SlideId;
          onStack.delete(m);
          comp.push(m);
        } while (m !== top.n);
        out.push(comp);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Guardas das navegações (para saber se uma saída ainda vale depois de uma volta no ciclo)
// ---------------------------------------------------------------------------------------------------------------

interface Guard {
  ast: ExprAst | null;
  /** `true` = a navegação exige a condição verdadeira; `false` = falsa (ramo `else`). */
  want: boolean;
}

interface GuardedNav {
  site: string;
  objectId?: ObjectId;
  action: Action;
  guards: readonly Guard[];
}

const parsed = new Map<string, ExprAst | null>();
function parseCached(src: string): ExprAst | null {
  let a = parsed.get(src);
  if (a === undefined) {
    const r = tryParseExpr(src);
    a = r.ok ? r.ast : null;
    parsed.set(src, a);
  }
  return a;
}

/** As navegações de um slide com as condições que as cercam (`when`, `if`/`else`). */
function guardedNavs(model: ProjectModel, analysis: FlowAnalysis, id: SlideId, slide: Slide): GuardedNav[] {
  const tapAnywhere = slide.advance.tapAnywhere === true && model.project.player.dialogueTapAdvance !== false;
  const out: GuardedNav[] = [];
  for (const l of collectActionLists(slide, { tapAnywhere })) {
    if (l.inert !== undefined || l.context !== 'normal' || !outcomeAllowed(l.outcome, analysis.mode)) continue;
    const visit = (list: readonly Action[], guards: readonly Guard[]): void => {
      for (const a of list) {
        const g = a.when !== undefined ? [...guards, { ast: parseCached(a.when), want: true }] : guards;
        if (isNavigationAction(a))
          out.push({
            site: l.where,
            ...(l.objectId !== undefined ? { objectId: l.objectId } : {}),
            action: a,
            guards: g,
          });
        if (a.do === 'if') {
          const c = parseCached(a.cond);
          visit(a.then, [...g, { ast: c, want: true }]);
          if (a.else) visit(a.else, [...g, { ast: c, want: false }]);
        } else for (const child of childActionLists(a)) visit(child, [...g, { ast: null, want: true }]);
      }
    };
    visit(l.list, []);
  }
  return out;
}

/**
 * Valor da condição sabendo SÓ que todo slide de `visited` já foi visitado (lógica de três valores: `undefined` =
 * não se sabe). `visited(X)`/`here(X)` com X no conjunto = verdadeiro; `!`, `and`, `or` e literais booleanos.
 */
function knownValue(ast: ExprAst, visited: ReadonlySet<SlideId>): boolean | undefined {
  switch (ast.k) {
    case 'bool':
      return ast.v;
    case 'call': {
      if ((ast.name === 'visited' || ast.name === 'here') && ast.args.length === 1) {
        const a = ast.args[0] as ExprAst;
        if (a.k === 'str' && visited.has(a.v)) return true;
      }
      return undefined;
    }
    case 'un': {
      if (ast.op !== '!') return undefined;
      const v = knownValue(ast.arg, visited);
      return v === undefined ? undefined : !v;
    }
    case 'and': {
      const l = knownValue(ast.l, visited);
      const r = knownValue(ast.r, visited);
      if (l === false || r === false) return false;
      return l === true && r === true ? true : undefined;
    }
    case 'or': {
      const l = knownValue(ast.l, visited);
      const r = knownValue(ast.r, visited);
      if (l === true || r === true) return true;
      return l === false && r === false ? false : undefined;
    }
    default:
      return undefined;
  }
}

const blocked = (n: GuardedNav, visited: ReadonlySet<SlideId>): boolean =>
  n.guards.some((g) => g.ast !== null && knownValue(g.ast, visited) === !g.want);

/** Navegações que podem ter gerado a aresta (mesmo lugar, objeto e ação; `goto`/`call`/`randomGoto` com o destino). */
function sources(navs: readonly GuardedNav[], e: FlowEdge): GuardedNav[] {
  return navs.filter((n) => {
    if (n.site !== e.site || n.objectId !== e.objectId || n.action.do !== e.via) return false;
    const a = n.action;
    if (a.do === 'goto' || a.do === 'call') return a.slide === e.to;
    if (a.do === 'randomGoto') return a.slides.includes(e.to as SlideId);
    return true;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// flow.inescapableLoop
// ---------------------------------------------------------------------------------------------------------------

/** Aresta que conta para o laço: navegação de jogo (não a abertura da pausa/HUD nem a ação feita na pausa). */
const loopEdge = (e: FlowEdge): boolean => isExitEdge(e) || e.rule !== undefined;

export function checkInescapableLoops(analysis: FlowAnalysis): VerifyIssue[] {
  const { model } = analysis;
  const out: Map<SlideId, VerifyIssue> = new Map();
  const bySource = new Map<SlideId, FlowEdge[]>();
  for (const e of analysis.edges) {
    if (!loopEdge(e)) continue;
    const l = bySource.get(e.from);
    if (l) l.push(e);
    else bySource.set(e.from, [e]);
  }
  const navCache = new Map<SlideId, GuardedNav[]>();
  const navsOf = (s: SlideId): GuardedNav[] => {
    let n = navCache.get(s);
    if (!n) {
      const slide = model.slides.get(s);
      n = slide ? guardedNavs(model, analysis, s, slide) : [];
      navCache.set(s, n);
    }
    return n;
  };
  /** A aresta ainda pode valer com todo slide de `visited` já visitado? */
  const live = (e: FlowEdge, visited: ReadonlySet<SlideId>): boolean => {
    if (!e.conditional) return true;
    const src = sources(navsOf(e.from), e);
    return src.length === 0 || src.some((n) => !blocked(n, visited));
  };
  const nodes = [...model.slides.keys()].filter((s) => analysis.reachable.has(s) && !isOverlaySlide(model, s));
  const succAll = (n: SlideId): SlideId[] => (bySource.get(n) ?? []).map((e) => e.to).filter(isSlide);
  const nontrivial = (c: readonly SlideId[]): boolean =>
    c.length > 1 || (bySource.get(c[0] as SlideId) ?? []).some((e) => e.to === c[0]);

  const examine = (comp: readonly SlideId[]): void => {
    const set = new Set(comp);
    const succ = (n: SlideId): SlideId[] =>
      (bySource.get(n) ?? []).filter((e) => isSlide(e.to) && set.has(e.to) && live(e, set)).map((e) => e.to as SlideId);
    const parts = stronglyConnected(comp, succ).filter((c) =>
      c.length > 1 ? true : succ(c[0] as SlideId).includes(c[0] as SlideId),
    );
    if (parts.length === 1 && (parts[0] as SlideId[]).length === comp.length) {
      const exits = comp.some((s) =>
        (bySource.get(s) ?? []).some((e) => (!isSlide(e.to) || !set.has(e.to)) && live(e, set)),
      );
      if (!exits) {
        const ordered = [...comp].sort((a, b) => (model.order.get(a) ?? 0) - (model.order.get(b) ?? 0));
        const first = ordered[0] as SlideId;
        const choices = ordered.filter((s) => (model.slides.get(s)?.choices?.items.length ?? 0) > 0);
        out.set(
          first,
          issue(
            'flow.inescapableLoop',
            `laço sem saída: ${ordered.length === 1 ? 'o slide volta a si mesmo' : `os slides ${listIds(ordered)} levam só uns aos outros`}${
              choices.length > 0 ? ' (as escolhas daqui também voltam ao laço)' : ''
            } — depois de uma volta, nenhuma escolha nem ação sai dele`,
            { slideId: first },
          ),
        );
      }
      return;
    }
    for (const p of parts) if (p.length < comp.length) examine(p);
  };
  for (const c of stronglyConnected(nodes, succAll)) if (nontrivial(c)) examine(c);
  return [...out.values()];
}

// ---------------------------------------------------------------------------------------------------------------
// vn.inheritsUnreached
// ---------------------------------------------------------------------------------------------------------------

export function checkInheritsUnreached(analysis: FlowAnalysis): VerifyIssue[] {
  const { model } = analysis;
  // projeto IMPORTADO: a herança vem do "Compactar em layout" do editor, que vincula slides IGUAIS pela ordem (o slide
  // resolvido é o copiado do original) — não é palco carregado pelo caminho; o aviso é dos projetos do roteiro/editor
  if (model.project.import !== undefined) return [];
  const succ = new Map<SlideId, SlideId[]>();
  for (const e of analysis.edges) {
    if (!isSlide(e.to)) continue;
    const l = succ.get(e.from);
    if (l) l.push(e.to);
    else succ.set(e.from, [e.to]);
  }
  const reachFrom = new Map<SlideId, Set<SlideId>>();
  const reach = (p: SlideId): Set<SlideId> => {
    let r = reachFrom.get(p);
    if (r) return r;
    r = new Set();
    const work = [...(succ.get(p) ?? [])];
    while (work.length > 0) {
      const n = work.pop() as SlideId;
      if (r.has(n)) continue;
      r.add(n);
      for (const m of succ.get(n) ?? []) if (!r.has(m)) work.push(m);
    }
    reachFrom.set(p, r);
    return r;
  };
  const out: VerifyIssue[] = [];
  for (const [id, raw] of model.raw) {
    const p = raw.inherits?.from;
    if (p === undefined || !model.slides.has(p) || !analysis.reachable.has(id)) continue;
    if ((succ.get(p) ?? []).includes(id) || reach(p).has(id)) continue;
    out.push(
      issue(
        'vn.inheritsUnreached',
        `o slide herda o palco de ${p}, que não leva a ele por nenhum caminho (o jogador chega aqui sem passar por ${p}) — corte a herança ou herde de um slide do caminho`,
        { slideId: id },
      ),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// asset.branchOnly
// ---------------------------------------------------------------------------------------------------------------

/**
 * Caixa do objeto no palco. Sem rotação na cadeia (o caso comum), a soma das posições — espelhar não muda a caixa;
 * com rotação, `worldBounds` do formato (a conta normativa).
 */
export function stageRect(o: SceneObject, ancestors: readonly SceneObject[]): Rect {
  let x = o.x;
  let y = o.y;
  if (o.rot) return worldBounds([...ancestors, o]);
  for (const a of ancestors) {
    if (a.rot) return worldBounds([...ancestors, o]);
    x += a.x;
    y += a.y;
  }
  return { x, y, w: o.w, h: o.h };
}

/** Imagem que cobre ≥ `fullscreenMinArea` do palco (pela caixa no palco, cortada pelo palco). */
export function isFullscreenImage(model: ProjectModel, o: SceneObject, ancestors: readonly SceneObject[]): boolean {
  if (o.kind !== 'image') return false;
  const { w, h } = model.project.stage;
  const min = VERIFY_CONFIG.fullscreenMinArea * w * h;
  // a área da própria imagem é o teto (a caixa de uma imagem girada é maior que ela)
  if (o.w * o.h < min) return false;
  const b = stageRect(o, ancestors);
  const iw = Math.max(0, Math.min(w, b.x + b.w) - Math.max(0, b.x));
  const ih = Math.max(0, Math.min(h, b.y + b.h) - Math.max(0, b.y));
  return iw * ih >= min;
}

/** Telas cheias de um slide (imagens que cobrem o palco), por asset. */
export function fullscreenAssets(model: ProjectModel, slide: Slide, visibleOnly: boolean): Map<AssetId, ObjectId> {
  const out = new Map<AssetId, ObjectId>();
  forEachObject(slide.objects, (o, ancestors) => {
    if (visibleOnly && (o.hidden === true || ancestors.some((a) => a.hidden === true))) return;
    if (o.kind === 'image' && isFullscreenImage(model, o, ancestors) && !out.has(o.image.asset))
      out.set(o.image.asset, o.id);
  });
  return out;
}

export function checkBranchOnly(analysis: FlowAnalysis): VerifyIssue[] {
  const { model } = analysis;
  // telas cheias por asset → slides alcançáveis que as mostram
  const shown = new Map<AssetId, { slide: SlideId; object: ObjectId }[]>();
  for (const [id, slide] of model.slides) {
    if (!analysis.reachable.has(id) || isOverlaySlide(model, id)) continue;
    for (const [asset, object] of fullscreenAssets(model, slide, false)) {
      const l = shown.get(asset);
      if (l) l.push({ slide: id, object });
      else shown.set(asset, [{ slide: id, object }]);
    }
  }
  if (shown.size === 0) return [];

  // grafo com um nó virtual por aresta de ITEM de escolha (menu → item → destino); raiz virtual (0) → entradas. Nós
  // numerados (arrays, não Map de texto): o projeto de 10 mil falas tem 10 mil slides.
  const ids = new Map<SlideId, number>();
  const nodeOf = (s: SlideId): number => {
    let n = ids.get(s);
    if (n === undefined) {
      n = succ.length;
      ids.set(s, n);
      succ.push([]);
      choice.push(undefined);
    }
    return n;
  };
  const succ: number[][] = [[]];
  const choice: ({ menu: SlideId; item: ObjectId } | undefined)[] = [undefined];
  const virtual = new Map<string, number>();
  for (const s of analysis.entries) (succ[0] as number[]).push(nodeOf(s));
  for (const e of analysis.edges) {
    if (!isSlide(e.to)) continue;
    const from = nodeOf(e.from);
    const to = nodeOf(e.to);
    const items = e.objectId !== undefined ? model.slides.get(e.from)?.choices?.items : undefined;
    if (e.objectId !== undefined && items?.includes(e.objectId) && isExitEdge(e)) {
      const key = `${e.from}|${e.objectId}`;
      let v = virtual.get(key);
      if (v === undefined) {
        v = succ.length;
        virtual.set(key, v);
        succ.push([]);
        choice.push({ menu: e.from, item: e.objectId });
        (succ[from] as number[]).push(v);
      }
      (succ[v] as number[]).push(to);
    } else (succ[from] as number[]).push(to);
  }
  const N = succ.length;
  // ordem pós-DFS (iterativa) e dominadores (Cooper, Harvey e Kennedy)
  const post = new Int32Array(N).fill(-1);
  const order: number[] = [];
  const seen = new Uint8Array(N);
  seen[0] = 1;
  const stack: number[] = [0];
  const iter: number[] = [0];
  while (stack.length > 0) {
    const n = stack[stack.length - 1] as number;
    const ss = succ[n] as number[];
    const i = iter[iter.length - 1] as number;
    if (i < ss.length) {
      iter[iter.length - 1] = i + 1;
      const m = ss[i] as number;
      if (!seen[m]) {
        seen[m] = 1;
        stack.push(m);
        iter.push(0);
      }
      continue;
    }
    stack.pop();
    iter.pop();
    post[n] = order.length;
    order.push(n);
  }
  const preds: number[][] = Array.from({ length: N }, () => []);
  for (let a = 0; a < N; a++) if (seen[a]) for (const b of succ[a] as number[]) (preds[b] as number[]).push(a);
  const idom = new Int32Array(N).fill(-1);
  idom[0] = 0;
  const intersect = (a: number, b: number): number => {
    let x = a;
    let y = b;
    while (x !== y) {
      while ((post[x] as number) < (post[y] as number)) x = idom[x] as number;
      while ((post[y] as number) < (post[x] as number)) y = idom[y] as number;
    }
    return x;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (let k = order.length - 1; k >= 0; k--) {
      const n = order[k] as number;
      if (n === 0) continue;
      let d = -1;
      for (const p of preds[n] as number[]) if ((idom[p] as number) >= 0) d = d < 0 ? p : intersect(p, d);
      if (d >= 0 && idom[n] !== d) {
        idom[n] = d;
        changed = true;
      }
    }
  }
  /** A escolha mais próxima que domina o slide (toda ida até ele passa pelo item), ou `undefined`. */
  const gate = (s: SlideId): { menu: SlideId; item: ObjectId } | undefined => {
    const start = ids.get(s);
    if (start === undefined) return undefined;
    let n = idom[start] as number;
    while (n > 0) {
      const c = choice[n];
      if (c) return c;
      n = idom[n] as number;
    }
    return undefined;
  };

  const out: VerifyIssue[] = [];
  for (const [asset, where] of shown) {
    const gates = where.map((w) => ({ w, g: gate(w.slide) }));
    if (gates.some((x) => x.g === undefined)) continue;
    const first = gates[0] as { w: { slide: SlideId; object: ObjectId }; g: { menu: SlideId; item: ObjectId } };
    const file = model.project.assets[asset]?.file;
    const item = model.slides.get(first.g.menu)?.objects.find((o) => o.id === first.g.item);
    const others = new Set(gates.map((x) => `${x.g?.menu}|${x.g?.item}`)).size - 1;
    out.push(
      issue(
        'asset.branchOnly',
        `a tela cheia ${asset}${file ? ` (${file})` : ''} só aparece num ramo: liberada pela escolha ${
          item?.name ? `«${item.name}» (${first.g.item})` : first.g.item
        } do slide ${first.g.menu}${others > 0 ? ` (e por mais ${others} escolha${others > 1 ? 's' : ''})` : ''}`,
        { slideId: first.w.slide, objectId: first.w.object },
      ),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// chapter.endsAtTitle
// ---------------------------------------------------------------------------------------------------------------

export function checkEndsAtTitle(analysis: FlowAnalysis): VerifyIssue[] {
  const { model } = analysis;
  const project = model.project;
  const toTitle = lastChapterEndOf(project) === 'title';
  const startChapter = chapterOf(model, project.start)?.id;
  const story = project.chapters.filter((c) => c.kind !== 'launcher');
  const out: VerifyIssue[] = [];
  // as saídas de jogo dos slides alcançáveis, por capítulo (uma passada só pelas arestas)
  const byChapter = new Map<string, FlowEdge[]>();
  for (const e of analysis.edges) {
    if (!analysis.reachable.has(e.from) || !isExitEdge(e)) continue;
    const c = model.index.location.get(e.from)?.chapter;
    if (c === undefined) continue;
    const l = byChapter.get(c);
    if (l) l.push(e);
    else byChapter.set(c, [e]);
  }
  story.forEach((ch, i) => {
    const next = story[i + 1];
    if (!next || ch.onEnd === 'loop') return;
    // sem `returnTo`: 'title' = todo capítulo volta ao título; 'start' = só o capítulo do começo do jogo
    if (!toTitle && ch.id !== startChapter) return;
    const ids = new Set(model.index.chapterSlides.get(ch.id) ?? []);
    let end: SlideId | undefined;
    let leaves = false;
    for (const e of byChapter.get(ch.id) ?? []) {
      if (e.to === 'endShow' && e.via !== 'menu' && end === undefined) end = e.from;
      if (e.via === 'startChapter' || e.via === 'newGame') leaves = true;
      else if (isSlide(e.to) && !ids.has(e.to)) leaves = true;
    }
    if (end === undefined || leaves) return;
    out.push(
      issue(
        'chapter.endsAtTitle',
        `o fim do capítulo ${ch.id} volta à tela de título e o próximo capítulo de história (${next.id}) só abre pela tela Capítulos — ligue o fim ao próximo capítulo ("Ao terminar este capítulo")`,
        { slideId: end },
      ),
    );
  });
  return out;
}
