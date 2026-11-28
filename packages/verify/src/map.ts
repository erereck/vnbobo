/**
 * Grafo do MAPA DO JOGO (F6 — L03 marco 1; F6_DESENHO §D4.3): o grafo de fluxo CONDENSADO em BLOCOS, puro e
 * determinístico (mesma entrada = mesmo JSON). Quem desenha é o editor (L09, `@xyflow/react`, num Worker).
 *
 * - **Blocos**: cadeias lineares viram um nó — o slide B entra no bloco do anterior A quando A tem UMA saída
 *   (B) e B tem UMA entrada (A), no mesmo capítulo e na mesma seção; uma entrada (início do projeto/capítulo)
 *   sempre começa bloco. Um anel sem começo (todos com 1 entrada e 1 saída) começa no 1º slide dele na
 *   ordem do projeto. Cada slide está em EXATAMENTE um bloco.
 * - **Arestas do desenho** (`edges`): as do fluxo que não são de sobreposição (pausa/HUD — `overlay`), de
 *   Regra do Capítulo (`rule`) nem passivas, agregadas por (bloco de origem, destino); o elo interno de uma
 *   cadeia não vira aresta (é o próprio bloco). Destino `endShow`/`dynamic` = saída do jogo / depende do
 *   histórico. Toda aresta não passiva do fluxo está numa aresta do mapa ou é um elo interno — salvo a VOLTA de uma
 *   região aberta só pela pausa/HUD (W19, autor-03: o `return` da Mochila para cada slide do capítulo), desenhada
 *   como aresta para `dynamic` ("volta para onde o jogador estava").
 * - **Arestas laterais** (`sideEdges`): pausa, HUD, Regra do Capítulo e as passivas (o `retry` de um
 *   checkpoint, `lastViewed`/`return` sem destino) — FORA do desenho por padrão (o filtro "mostrar
 *   pausa/HUD/regras" da L09); nos nós viram selos (`badges`). W19: a volta de uma região aberta só pela pausa/HUD
 *   (`overlayReturnSides`) também, com o lado da chamada — uma aresta por chamador.
 * - **Achados**: `MapOptions.findings` (os do Verificar que o editor já rodou — o mapa não roda o
 *   verificador de novo) contados por código no bloco do slide citado (`slideId`; `alsoIn` não conta, para
 *   os selos baterem com as contagens do painel).
 */
import type { ChapterId, SectionId, Slide, SlideId } from '@vnbobo/format';
import { buildModel } from './model.ts';
import { analyzeFlow } from './graph.ts';
import type { FlowEdge, FlowGraph, FlowOptions, VerifyCode, VerifyIssue } from './types.ts';

/** Tipo do bloco (pt-BR na interface: fala / menu / minigame / fim / oculto). */
export type MapNodeKind = 'dialogue' | 'menu' | 'minigame' | 'end' | 'hidden';

/**
 * Selos do bloco: `entry` (começa o projeto ou um capítulo), `pause` (abre a pausa), `hud` (o HUD do
 * capítulo aparece), `chapterRule` (vale uma Regra do Capítulo), `overlay` (o bloco É a pausa/o HUD).
 */
export type MapBadge = 'entry' | 'pause' | 'hud' | 'chapterRule' | 'overlay';

export interface MapNode {
  /** O 1º slide do bloco (estável enquanto ele for o começo da cadeia). */
  id: SlideId;
  /** Slides do bloco, na ordem da cadeia. */
  slides: SlideId[];
  chapter: ChapterId;
  section: SectionId;
  kind: MapNodeKind;
  /** Nome do 1º slide, ou o 1º texto dele, ou o ID. */
  title: string;
  /** Achados do Verificar por código (só os que citam um slide do bloco). */
  findings: Partial<Record<VerifyCode, number>>;
  badges: MapBadge[];
}

export interface MapEdge {
  /** Bloco de origem. */
  from: SlideId;
  /** Bloco de destino, `endShow` (saída do jogo) ou `dynamic` (depende do histórico/save). */
  to: SlideId | 'endShow' | 'dynamic';
  /** `via` distintos das arestas do fluxo agregadas (ordenados). */
  vias: string[];
  /** TODAS as arestas agregadas são condicionais (tracejada). */
  conditional: boolean;
  /** Quantas arestas do fluxo esta aresta junta. */
  count: number;
  /** Resultado de módulo/desafio (`win`, `lose`, `skip`, nome) ou texto do botão — até 3, separados por " / ". */
  label?: string;
}

export interface MapSideEdge extends Omit<MapEdge, 'label'> {
  /** De onde vem: a pausa, o HUD, uma Regra do Capítulo ou uma aresta passiva. */
  side: 'pause' | 'hud' | 'rule' | 'passive';
}

export interface MapGraph {
  nodes: MapNode[];
  edges: MapEdge[];
  sideEdges: MapSideEdge[];
  /** Slide → bloco (o `id` do nó). */
  nodeOf: Record<SlideId, SlideId>;
}

export interface MapOptions extends FlowOptions {
  /** O grafo de fluxo já montado (`buildFlowGraph` com as mesmas opções); ausente = monta. */
  flow?: FlowGraph;
  /** Achados do Verificar (para os selos por código). */
  findings?: readonly Pick<VerifyIssue, 'code' | 'slideId'>[];
}

const TITLE_MAX = 60;
const LABEL_MAX = 40;

function clip(s: string, max: number): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Primeiro texto visível do slide (formas com texto, na ordem de desenho). */
function firstText(slide: Slide): string {
  const visit = (objects: Slide['objects']): string => {
    for (const o of objects) {
      if (o.kind === 'shape' && o.text) {
        const t = o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join(' ');
        if (t.trim()) return t;
      }
      if (o.kind === 'group') {
        const t = visit(o.children);
        if (t) return t;
      }
    }
    return '';
  };
  return visit(slide.objects);
}

/** Texto de um objeto do slide (o rótulo da aresta de um botão). */
function objectText(slide: Slide | undefined, id: string): string {
  if (!slide) return '';
  let found = '';
  const visit = (objects: Slide['objects']): boolean => {
    for (const o of objects) {
      if (o.id === id) {
        if (o.kind === 'shape' && o.text)
          found = o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join(' ');
        if (!found.trim()) found = o.name;
        return true;
      }
      if (o.kind === 'group' && visit(o.children)) return true;
    }
    return false;
  };
  visit(slide.objects);
  return found;
}

function outcomeLabel(site: string | undefined): string | undefined {
  if (!site) return undefined;
  const m = /^(?:module|challenge)\.(?:on(Win|Lose|Skip)|outcomes\.(.+))$/.exec(site);
  if (!m) return undefined;
  return m[1] ? m[1].toLowerCase() : m[2];
}

function sideOf(e: FlowEdge, hudSlides: ReadonlySet<SlideId>): MapSideEdge['side'] | null {
  if (e.rule !== undefined) return 'rule';
  if (e.overlay !== undefined) return hudSlides.has(e.overlay) ? 'hud' : 'pause';
  if (e.passive) return 'passive';
  return null;
}

/**
 * W19 (autor-03): a VOLTA (`return`) de uma região aberta SÓ pela pausa ou pelo HUD (a Mochila do Inventário
 * "pela mochila no HUD": o HUD chama a Mochila em CADA slide do capítulo, e o "Voltar" dela volta a cada um). O
 * chamador `c` que só chama pela sobreposição (nenhum `call` desenhado sai dele) só recebe essa volta de uma região
 * aberta pela pausa/HUD — então a aresta é lateral (`hud`/`pause`, a da chamada). Chamador que TAMBÉM chama por um
 * botão do slide: a volta pode ser dessa chamada — fica no desenho (conservador). Devolve o lado, ou `null`.
 */
function overlayReturnSides(
  edges: readonly FlowEdge[],
  hudSlides: ReadonlySet<SlideId>,
): (e: FlowEdge) => 'hud' | 'pause' | null {
  const overlayCallers = new Map<SlideId, 'hud' | 'pause'>();
  const drawnCallers = new Set<SlideId>();
  for (const e of edges) {
    if (e.via !== 'call') continue;
    const s = sideOf(e, hudSlides);
    if (s === 'hud' || s === 'pause') {
      if (overlayCallers.get(e.from) !== 'hud') overlayCallers.set(e.from, s);
    } else if (s === null) drawnCallers.add(e.from);
  }
  return (e) =>
    e.via === 'return' && e.to !== 'endShow' && e.to !== 'dynamic' && !drawnCallers.has(e.to)
      ? (overlayCallers.get(e.to) ?? null)
      : null;
}

/** Grafo do mapa (ver o topo do arquivo). */
export function buildMapGraph(
  project: Parameters<typeof buildModel>[0],
  sections: Parameters<typeof buildModel>[1],
  opts: MapOptions = {},
): MapGraph {
  const flow =
    opts.flow ??
    (() => {
      const a = analyzeFlow(buildModel(project, sections), opts);
      return {
        slides: a.model.slides,
        edges: a.edges,
        entries: a.entries,
        reachable: a.reachable,
        index: a.model.index,
      };
    })();
  const { slides, index } = flow;
  const ids = [...slides.keys()];
  const order = new Map(ids.map((id, i) => [id, i] as const));
  const entries = new Set(flow.entries);
  const hudSlides = new Set<SlideId>();
  for (const ch of project.chapters) if (ch.hud?.slide !== undefined) hudSlides.add(ch.hud.slide);
  const pauseSlides = new Set<SlideId>();
  for (const ch of project.chapters) if (ch.pauseSlide !== undefined) pauseSlides.add(ch.pauseSlide);

  // --- vizinhos do DESENHO (destinos distintos, inclusive `endShow`/`dynamic`) --------------------------
  const outs = new Map<SlideId, Set<string>>();
  const ins = new Map<SlideId, Set<SlideId>>();
  const drawn: FlowEdge[] = [];
  /** `back`: a volta de uma região aberta pela pausa/HUD (W19) — lateral, mas não é selo do bloco de onde sai. */
  const side: { e: FlowEdge; side: MapSideEdge['side']; back?: true }[] = [];
  const overlayReturn = overlayReturnSides(flow.edges, hudSlides);
  for (const e of flow.edges) {
    if (!slides.has(e.from)) continue;
    const s = sideOf(e, hudSlides);
    if (s !== null) {
      side.push({ e, side: s });
      continue;
    }
    // W19 (autor-03): a volta da região aberta pela pausa/HUD vai para o lado (uma por chamador) e, no desenho, para
    // `dynamic` ("volta para onde o jogador estava" — as do mesmo bloco viram UMA aresta) — senão cada slide do
    // capítulo ganha a entrada "← Mochila" e nenhuma cadeia de falas forma bloco
    const back = overlayReturn(e);
    if (back !== null) side.push({ e, side: back, back: true });
    const d: FlowEdge = back !== null ? { ...e, to: 'dynamic', conditional: true } : e;
    drawn.push(d);
    const o = outs.get(d.from) ?? new Set<string>();
    o.add(d.to);
    outs.set(d.from, o);
    if (d.to !== 'endShow' && d.to !== 'dynamic' && slides.has(d.to)) {
      const i = ins.get(d.to) ?? new Set<SlideId>();
      i.add(d.from);
      ins.set(d.to, i);
    }
  }
  const loc = (s: SlideId) => index.location.get(s);
  /** B entra no bloco do único anterior A? */
  const joinsPrevious = (b: SlideId): SlideId | null => {
    if (entries.has(b) || hudSlides.has(b) || pauseSlides.has(b)) return null;
    const p = ins.get(b);
    if (!p || p.size !== 1) return null;
    const a = p.values().next().value as SlideId;
    if (a === b) return null;
    const o = outs.get(a);
    if (!o || o.size !== 1 || !o.has(b)) return null;
    const la = loc(a);
    const lb = loc(b);
    if (!la || !lb || la.chapter !== lb.chapter || la.section !== lb.section) return null;
    return a;
  };

  // --- blocos ---------------------------------------------------------------------------------------
  const nodeOf = new Map<SlideId, SlideId>();
  const blocks: SlideId[][] = [];
  const grow = (head: SlideId): void => {
    const block = [head];
    nodeOf.set(head, head);
    let cur = head;
    for (;;) {
      const o = outs.get(cur);
      if (!o || o.size !== 1) break;
      const nxt = o.values().next().value as string;
      if (nxt === 'endShow' || nxt === 'dynamic' || !slides.has(nxt) || nodeOf.has(nxt)) break;
      if (joinsPrevious(nxt) !== cur) break;
      block.push(nxt);
      nodeOf.set(nxt, head);
      cur = nxt;
    }
    blocks.push(block);
  };
  for (const s of ids) if (!nodeOf.has(s) && joinsPrevious(s) === null) grow(s);
  // anéis sem começo: o 1º slide (ordem do projeto) começa o bloco
  for (const s of ids) if (!nodeOf.has(s)) grow(s);
  blocks.sort((a, b) => (order.get(a[0] as SlideId) ?? 0) - (order.get(b[0] as SlideId) ?? 0));

  // --- arestas agregadas ----------------------------------------------------------------------------
  const nextInBlock = new Map<SlideId, SlideId>();
  for (const b of blocks) for (let i = 0; i + 1 < b.length; i++) nextInBlock.set(b[i] as SlideId, b[i + 1] as SlideId);
  interface Agg {
    from: SlideId;
    to: SlideId | 'endShow' | 'dynamic';
    vias: Set<string>;
    conditional: boolean;
    count: number;
    labels: string[];
  }
  const target = (to: FlowEdge['to']): SlideId | 'endShow' | 'dynamic' =>
    to === 'endShow' || to === 'dynamic' ? to : (nodeOf.get(to) ?? to);
  const aggregate = (list: readonly FlowEdge[], keyExtra: (e: FlowEdge) => string, withLabels: boolean) => {
    const out = new Map<string, Agg & { extra: string }>();
    for (const e of list) {
      const from = nodeOf.get(e.from) as SlideId;
      if (from === undefined) continue;
      if (withLabels && nextInBlock.get(e.from) === e.to) continue; // elo interno da cadeia
      const to = target(e.to);
      const extra = keyExtra(e);
      const k = `${from}\u0000${to}\u0000${extra}`;
      let a = out.get(k);
      if (!a) {
        a = { from, to, vias: new Set(), conditional: true, count: 0, labels: [], extra };
        out.set(k, a);
      }
      a.vias.add(e.via);
      a.conditional &&= e.conditional;
      a.count++;
      if (withLabels) {
        const label =
          outcomeLabel(e.site) ??
          (e.objectId !== undefined ? clip(objectText(slides.get(e.from), e.objectId), LABEL_MAX) : '');
        if (label && !a.labels.includes(label)) a.labels.push(label);
      }
    }
    return [...out.values()];
  };
  const toOrder = (t: string): number =>
    t === 'endShow' ? Number.MAX_SAFE_INTEGER - 1 : t === 'dynamic' ? Number.MAX_SAFE_INTEGER : (order.get(t) ?? 0);
  const sortAgg = <T extends { from: SlideId; to: string; extra?: string }>(l: T[]): T[] =>
    l.sort(
      (a, b) =>
        (order.get(a.from) ?? 0) - (order.get(b.from) ?? 0) ||
        toOrder(a.to) - toOrder(b.to) ||
        (a.extra ?? '').localeCompare(b.extra ?? ''),
    );
  const edges: MapEdge[] = sortAgg(aggregate(drawn, () => '', true)).map((a) => ({
    from: a.from,
    to: a.to,
    vias: [...a.vias].sort(),
    conditional: a.conditional,
    count: a.count,
    ...(a.labels.length
      ? { label: a.labels.slice(0, 3).join(' / ') + (a.labels.length > 3 ? ` (+${a.labels.length - 3})` : '') }
      : {}),
  }));
  const sideBy = new Map<FlowEdge, MapSideEdge['side']>(side.map((x) => [x.e, x.side]));
  const sideEdges: MapSideEdge[] = sortAgg(
    aggregate(
      side.map((x) => x.e),
      (e) => sideBy.get(e) as string,
      false,
    ),
  ).map((a) => ({
    from: a.from,
    to: a.to,
    vias: [...a.vias].sort(),
    conditional: a.conditional,
    count: a.count,
    side: a.extra as MapSideEdge['side'],
  }));

  // --- nós ------------------------------------------------------------------------------------------
  const findings = new Map<SlideId, Partial<Record<VerifyCode, number>>>();
  for (const f of opts.findings ?? []) {
    if (f.slideId === undefined) continue;
    const node = nodeOf.get(f.slideId);
    if (node === undefined) continue;
    const c = findings.get(node) ?? {};
    c[f.code] = (c[f.code] ?? 0) + 1;
    findings.set(node, c);
  }
  const sideFrom = new Map<SlideId, Set<MapSideEdge['side']>>();
  for (const x of side) {
    if (x.back) continue;
    const s = sideFrom.get(x.e.from) ?? new Set();
    s.add(x.side);
    sideFrom.set(x.e.from, s);
  }
  const nodes: MapNode[] = blocks.map((block) => {
    const head = block[0] as SlideId;
    const last = block[block.length - 1] as SlideId;
    const l = loc(head);
    const slide = slides.get(head) as Slide;
    const all = block.map((s) => slides.get(s) as Slide);
    const lastOuts = [...(outs.get(last) ?? [])];
    const slideOuts = lastOuts.filter((t) => t !== 'endShow' && t !== 'dynamic');
    const kind: MapNodeKind = all.every((s) => s.hidden)
      ? 'hidden'
      : all.some((s) => s.module !== undefined || s.challenge !== undefined)
        ? 'minigame'
        : slideOuts.length >= 2
          ? 'menu'
          : slideOuts.length === 0
            ? 'end'
            : 'dialogue';
    const badges = new Set<MapBadge>();
    if (block.some((s) => entries.has(s))) badges.add('entry');
    if (block.some((s) => hudSlides.has(s) || pauseSlides.has(s))) badges.add('overlay');
    for (const s of block)
      for (const k of sideFrom.get(s) ?? []) {
        if (k === 'rule') badges.add('chapterRule');
        else if (k === 'pause' || k === 'hud') badges.add(k);
      }
    const order: MapBadge[] = ['entry', 'overlay', 'pause', 'hud', 'chapterRule'];
    return {
      id: head,
      slides: block,
      chapter: l?.chapter ?? '',
      section: l?.section ?? '',
      kind,
      title: clip(slide.name ?? '', TITLE_MAX) || clip(firstText(slide), TITLE_MAX) || head,
      findings: findings.get(head) ?? {},
      badges: order.filter((b) => badges.has(b)),
    };
  });
  const nodeOfRecord: Record<SlideId, SlideId> = {};
  for (const s of ids) nodeOfRecord[s] = nodeOf.get(s) as SlideId;
  return { nodes, edges, sideEdges, nodeOf: nodeOfRecord };
}
