/**
 * Teste de toque NORMATIVO (topo de `@vnbobo/format/src/types/objects.ts`, FORMATO §6):
 *
 * 1. O alvo é o objeto-folha PINTADO mais de cima no ponto, com a pose ANIMADA atual.
 *    Invisíveis (inclusive opacidade animada 0 e mídia `hideWhenStopped` parada) e
 *    `hit: 'none'` (no objeto ou num grupo ancestral) são transparentes. Grupo não é pintado
 *    (os filhos são) — exceto com `raster` ativo, que é pintado na caixa do raster.
 * 2. Link de TRECHO (`Run.link`, FORMATO §6.2) primeiro: se o ponto está sobre um trecho da folha
 *    com link da interação pedida, ele vence a ação da própria forma e a dos grupos (como no
 *    PowerPoint, em que o hyperlink do texto vale sobre o da forma). Resultado:
 *    `{ painted, target: painted, link }`. A área do trecho são os retângulos das linhas dele,
 *    medidos no navegador; sem layout (happy-dom/Node) vale o retângulo do texto inteiro e o
 *    1º trecho com link.
 * 3. Senão, a interação pedida é procurada na folha e nos grupos ancestrais (do mais próximo ao
 *    topo). Clique também vale para gatilhos de sequência interativa. Sem interação → `null`
 *    (o de cima TAPA os de baixo). Objeto desabilitado (ele ou um ancestral) tapa e não dispara.
 * 4. `uiOnly` (slide `tapAnywhere`): clique só vale se houver `ui` entre a folha e o alvo (no
 *    link de trecho, o alvo é a própria folha).
 * 5. `hit: 'auto'`: imagem/mídia = geometria (máscara) ou caixa, ignorando o alfa; forma com
 *    preenchimento (qualquer alfa) = geometria (+ contorno + texto); forma sem preenchimento =
 *    contorno (tolerância `STROKE_HIT_TOLERANCE_PT`) + retângulo do texto; controle/hotspot =
 *    caixa; `raster` ativo = caixa do raster. Geometria com vários caminhos = UNIÃO deles.
 * 6. Ampliação no toque (`touch` + `minTargetPt`): SÓ para clique e só quando o teste normal
 *    deu `null`. Se a folha pintada no ponto tem trechos com link (e não tem interação própria),
 *    só eles podem ser ampliados (um trecho pequeno DENTRO da própria forma). Senão, candidatos =
 *    objetos com clique e trechos com link de clique, visíveis, habilitados, menores que o mínimo
 *    em alguma dimensão, cuja caixa ampliada (centralizada) contém o ponto e que estejam ACIMA do
 *    objeto pintado no ponto (se houver). Vence o mais próximo (empate: o de cima).
 *    Interpretação registrada no CONTRACT: "nenhum outro objeto pintado" = nenhum objeto
 *    pintado por cima do candidato nem com interação própria; um fundo pintado SEM interação
 *    por baixo (ex. a imagem de cenário em tela cheia) não impede a ampliação — senão ela
 *    nunca aconteceria nos slides do SUB, que têm o cenário como objeto.
 */
import type { Action, Rect } from '@vnbobo/format';
import { distanceToPolylines, pointInFill, pointInRect } from './geometry.ts';
import type { HitResult, HitTestOptions } from './index.ts';
import type { ObjectNode } from './node.ts';

/** Tolerância (pt) para tocar no contorno de formas sem preenchimento. */
export const STROKE_HIT_TOLERANCE_PT = 3;

/** Link de trecho de texto atingido (`Run.link`): parágrafo, trecho e as ações da interação pedida. */
export interface RunLinkHit {
  paragraph: number;
  run: number;
  actions: Action[];
}

/**
 * `HitResult` com o link de trecho. Desde o fim da onda 1 o campo `link` está no próprio
 * `HitResult` do barril (pedido atendido); este nome fica como sinônimo compatível.
 */
export interface LinkedHitResult extends HitResult {
  /** Presente quando o alvo é um trecho com link: rode ESTAS ações (não `target.object.on`). */
  link?: RunLinkHit;
}

export interface HitScene {
  /** Todos os nós na ordem de desenho (DFS). */
  nodes: readonly ObjectNode[];
  /** Gatilhos de sequência interativa. */
  triggers: ReadonlySet<string>;
}

function hasInteraction(n: ObjectNode, kind: 'click' | 'hover', triggers: ReadonlySet<string>): boolean {
  const on = n.object.on;
  if (kind === 'hover') return !!on?.hover && on.hover.length > 0;
  return (!!on?.click && on.click.length > 0) || triggers.has(n.id);
}

/** `hit: 'none'` no objeto ou em algum grupo ancestral. */
function transparent(n: ObjectNode): boolean {
  for (let p: ObjectNode | null = n; p; p = p.parent) if (p.object.hit === 'none') return true;
  return false;
}

/** Algum ancestral com raster ativo (os filhos não são desenhados). */
function underRaster(n: ObjectNode): boolean {
  for (let p = n.parent; p; p = p.parent) if (p.activeRasterBox()) return true;
  return false;
}

function isLeaf(n: ObjectNode): boolean {
  return n.object.kind !== 'group' || n.activeRasterBox() !== null;
}

function hittable(n: ObjectNode): boolean {
  return n.visibleInChain() && !n.mediaHidden && !transparent(n) && !underRaster(n) && n.opacityInChain() > 0.001;
}

/** O ponto (local, pt da caixa) está na área pintada do objeto? */
export function paintedAt(n: ObjectNode, x: number, y: number): boolean {
  const o = n.object;
  const box: Rect = { x: 0, y: 0, w: o.w, h: o.h };
  const raster = n.activeRasterBox();
  if (raster) return pointInRect(raster, x, y);
  if (o.hit === 'bounds' || o.kind === 'control' || o.kind === 'hotspot') return pointInRect(box, x, y);
  if (o.kind === 'image' || o.kind === 'media') {
    if (!o.geometry || ('preset' in o.geometry && o.geometry.preset === 'rect')) return pointInRect(box, x, y);
    return pointInFill(n.hitShape().fill, x, y);
  }
  if (o.kind !== 'shape') return false;
  const shape = n.hitShape();
  if (o.fill.type !== 'none' && pointInFill(shape.fill, x, y)) return true;
  if (o.line && shape.stroke.length > 0) {
    const tol = Math.max(o.line.width / 2, STROKE_HIT_TOLERANCE_PT);
    if (distanceToPolylines(shape.stroke, x, y) <= tol) return true;
  }
  const tr = n.textRect();
  return tr !== null && pointInRect(tr, x, y);
}

function uiInChain(from: ObjectNode, to: ObjectNode): boolean {
  for (let p: ObjectNode | null = from; p; p = p.parent) {
    if (p.object.ui) return true;
    if (p === to) break;
  }
  return false;
}

/**
 * `uiOnly` na AMPLIAÇÃO com a MESMA regra do toque direto (`uiInChain(folha, dono)`): o dono `n`
 * vale se alguma folha dele tem `ui` no caminho até ele — ou seja, `n` ou algum descendente é
 * `ui`. `ui` num grupo ACIMA do dono não vale (antes a ampliação aceitava, e um filho pequeno sem
 * `ui` dentro de um grupo `ui` disparava com o dedo PERTO e não EM CIMA — Pedido 5 do T09).
 */
function uiReaches(n: ObjectNode): boolean {
  return !!n.object.ui || n.children.some(uiReaches);
}

/** Folha pintada mais de cima no ponto (pt do palco). */
export function topPainted(scene: HitScene, x: number, y: number): ObjectNode | null {
  for (let i = scene.nodes.length - 1; i >= 0; i--) {
    const n = scene.nodes[i] as ObjectNode;
    if (!isLeaf(n) || !hittable(n)) continue;
    const p = n.toLocal(x, y);
    if (p && paintedAt(n, p.x, p.y)) return n;
  }
  return null;
}

function distToRect(r: Rect, x: number, y: number): number {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

/** Folha visível mais de cima dentro de um nó (para `painted` na ampliação de um grupo). */
function topLeafOf(n: ObjectNode): ObjectNode {
  if (isLeaf(n)) return n;
  for (let i = n.children.length - 1; i >= 0; i--) {
    const c = n.children[i] as ObjectNode;
    if (hittable(c)) return topLeafOf(c);
  }
  return n;
}

/**
 * Áreas dos trechos com link de `n` no referencial do BLOCO de texto (pt). Sem layout: o
 * retângulo do texto inteiro para o 1º trecho (os outros ficam sem área).
 */
function linkAreasOf(n: ObjectNode, links: readonly RunLinkHit[]): Rect[][] {
  const measured = n.linkAreas(links);
  if (measured) return measured;
  const tr = n.textRect();
  return links.map((_, i) => (i === 0 && tr ? [{ x: 0, y: 0, w: tr.w, h: tr.h }] : []));
}

/** Trecho com link da interação pedida sob o ponto (pt do palco), na folha `n`. */
function runLinkAt(n: ObjectNode, x: number, y: number, kind: 'click' | 'hover'): RunLinkHit | null {
  const links = n.linkRuns(kind);
  if (links.length === 0) return null;
  const p = n.toLocal(x, y);
  const q = p ? n.boxToText(p.x, p.y) : null;
  if (!q) return null;
  const areas = linkAreasOf(n, links);
  for (let i = 0; i < links.length; i++) {
    for (const r of areas[i] ?? []) if (pointInRect(r, q.x, q.y)) return links[i] as RunLinkHit;
  }
  return null;
}

interface Candidate {
  node: ObjectNode;
  link?: RunLinkHit;
  dist: number;
}

/** Trechos com link de clique de `n` menores que `min`, cuja área ampliada contém o ponto. */
function linkCandidates(n: ObjectNode, x: number, y: number, min: number): Candidate[] {
  const links = n.linkRuns('click');
  if (links.length === 0) return [];
  const areas = linkAreasOf(n, links);
  const out: Candidate[] = [];
  links.forEach((link, i) => {
    let best: number | null = null;
    for (const a of areas[i] ?? []) {
      const b = n.textRectToStage(a);
      if (!b || (b.w >= min && b.h >= min)) continue;
      const w = Math.max(b.w, min);
      const h = Math.max(b.h, min);
      if (!pointInRect({ x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h }, x, y)) continue;
      const d = distToRect(b, x, y);
      if (best === null || d < best) best = d;
    }
    if (best !== null) out.push({ node: n, link, dist: best });
  });
  return out;
}

function better(c: Candidate, best: Candidate | null): boolean {
  return !best || c.dist < best.dist || (c.dist === best.dist && c.node.index > best.node.index);
}

export function hitTest(scene: HitScene, x: number, y: number, opts: HitTestOptions = {}): LinkedHitResult | null {
  const kind = opts.interaction ?? 'click';
  const painted = topPainted(scene, x, y);
  if (painted && painted.enabledInChain()) {
    if (!(kind === 'click' && opts.uiOnly && !uiInChain(painted, painted))) {
      const link = runLinkAt(painted, x, y, kind);
      if (link) return { painted, target: painted, link };
    }
    for (let t: ObjectNode | null = painted; t; t = t.parent) {
      if (!hasInteraction(t, kind, scene.triggers)) continue;
      if (kind === 'click' && opts.uiOnly && !uiInChain(painted, t)) break;
      return { painted, target: t };
    }
  }
  if (kind !== 'click' || !opts.touch || !opts.minTargetPt || opts.minTargetPt <= 0) return null;
  const min = opts.minTargetPt;
  if (painted) {
    // painted com interação própria (mesmo desabilitado/filtrado por uiOnly) bloqueia a ampliação
    for (let t: ObjectNode | null = painted; t; t = t.parent) if (hasInteraction(t, kind, scene.triggers)) return null;
    // forma com trechos com link: só os trechos DELA podem ser ampliados
    if (painted.linkRuns('click').length > 0) {
      if (!painted.enabledInChain() || (opts.uiOnly && !uiInChain(painted, painted))) return null;
      let best: Candidate | null = null;
      for (const c of linkCandidates(painted, x, y, min)) if (better(c, best)) best = c;
      return best?.link ? { painted, target: painted, link: best.link } : null;
    }
  }
  let best: Candidate | null = null;
  for (const n of scene.nodes) {
    if (painted && n.lastIndex <= painted.index) continue;
    // `uiOnly`: a mesma regra do toque direto — dono com `ui` nele ou numa folha abaixo; trecho
    // com link só com `ui` na própria folha (no toque direto, o alvo do link é a folha).
    const own = hasInteraction(n, 'click', scene.triggers) && (!opts.uiOnly || uiReaches(n));
    const links = isLeaf(n) && n.linkRuns('click').length > 0 && (!opts.uiOnly || !!n.object.ui);
    if (!own && !links) continue;
    if (!hittable(n) || !n.enabledInChain()) continue;
    if (own) {
      const b = n.measuredBounds();
      if (b.w < min || b.h < min) {
        const w = Math.max(b.w, min);
        const h = Math.max(b.h, min);
        const grown: Rect = { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
        if (pointInRect(grown, x, y)) {
          const c: Candidate = { node: n, dist: distToRect(b, x, y) };
          if (better(c, best)) best = c;
        }
      }
    }
    if (links) for (const c of linkCandidates(n, x, y, min)) if (better(c, best)) best = c;
  }
  if (!best) return null;
  if (best.link) return { painted: best.node, target: best.node, link: best.link };
  return { painted: topLeafOf(best.node), target: best.node };
}
