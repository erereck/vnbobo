/**
 * Onde pôr o botão ❚❚ (achado 5 da aceitação da F0; G7 — PLANO_F2): numa tela 16:9 (sem faixa
 * lateral) o botão no canto de cima à direita cobria a seta "»" da caixa de fala do SUB. Regra:
 *
 * 1. Há FAIXA lateral (letterbox) que caiba o botão → na faixa da direita, em cima (fora do palco;
 *    como antes). Há faixa em CIMA/embaixo (tela mais alta que 16:9) → na faixa de cima, à direita.
 * 2. Sem faixa, o botão fica SOBRE o palco, semitransparente, no primeiro canto LIVRE na ordem
 *    cima-direita → cima-esquerda → baixo-esquerda → baixo-direita → meio da direita → meio da
 *    esquerda → meio de cima: livre = a caixa do botão (com uma folga) não encosta em NENHUM objeto
 *    do slide que recebe toque (clique, hover, link de trecho, item de escolha, campo de texto; no
 *    slide de fala, só os `ui`, os únicos que recebem clique ali). A caixa usada é a de LAYOUT do
 *    objeto (`baseBounds`): a seta "»" que só aparece no fim do typewriter já conta na entrada.
 * 3. Nenhum livre → o de menor sobreposição (registrado como `blocked > 0`).
 *
 * W18 (correção final): obstáculos de 2ª ORDEM (`soft`, aditivo) — o que fica na tela sem receber toque e o botão não
 * deveria tapar: o PLACAR/dinheiro/vidas do HUD do capítulo (`controlspot.ts#hudContentRects`, sempre na tela) e as
 * caixas de fala e vagas do layout do slide (`quickmenu.ts#quickObstacles`). Vence o 1º canto livre de TUDO; sem ele, o
 * livre de alvos de toque que tapa menos do resto (`covered`); sem esse, a regra 3. Antes o ❚❚ saía de cima da Mochila
 * (alvo de toque) e ia para o canto de cima à esquerda, sobre o "0 pts" do placar.
 *
 * Alvos que cobrem METADE do palco ou mais (`PAUSE_IGNORE_TARGET_FRAC`: o vídeo de abertura do Salve
 * com clique, botões invisíveis de tela cheia) não contam: não há canto livre deles e o botão cobre
 * menos de 1 % da área — o resto continua tocável (varredura dos 3 jogos, G7).
 *
 * A mesma regra põe os botões flutuantes da pausa SOBREPOSTA (a pausa do SUB é um slide do capítulo,
 * sem lista do player): ⚙ Configurações e ⛶ tela cheia EMPILHADOS (`height` = a coluna inteira), na
 * vez do ❚❚ (que some na pausa) e livres dos objetos com toque do slide da pausa — e, desde a W7, também do
 * TEXTO visível dela (o HUD de dinheiro do SUB no canto de cima à direita: `controlspot.ts#contentRects`),
 * conferido de novo enquanto a pausa está aberta (a loja/o deck mudam o slide) sem pular de um canto ainda livre.
 *
 * Puro (sem DOM): `pauseSpot` recebe a geometria e as caixas; o `app.ts` lê a visão (`interactiveRects`).
 */
import type { Rect, SceneObject } from '@vnbobo/format';

export type PauseCorner = 'band-right' | 'band-top' | 'tr' | 'tl' | 'bl' | 'br' | 'mr' | 'ml' | 'tc';

export interface PauseGeometry {
  /** Tamanho da área do player (px CSS). */
  viewportW: number;
  viewportH: number;
  /** Encaixe do palco (`StageFit`): px por pt e faixas. */
  scale: number;
  offsetX: number;
  offsetY: number;
  /** Lado do botão (px; padrão `--vnbobo-touch-min`). */
  size: number;
  /**
   * Altura do que vai no lugar (px; padrão `size`): os botões EMPILHADOS da pausa sobreposta (⚙ + ⛶ —
   * G7). A largura é sempre `size`.
   */
  height?: number;
  /** Margem até a borda (px). */
  margin: number;
  /** Áreas seguras (`env(safe-area-inset-*)`, px). */
  safe?: { top: number; right: number; bottom: number; left: number };
}

export interface PauseSpot {
  corner: PauseCorner;
  /** Canto de cima à esquerda do botão (px CSS, relativo à área do player). */
  x: number;
  y: number;
  /** O botão fica por cima do palco (semitransparente). */
  onStage: boolean;
  /** Área (pt²) que o botão (com a folga) cobre de objetos com toque; 0 = livre. */
  blocked: number;
  /** W18 (correção final, aditivo): área (pt²) coberta dos obstáculos de 2ª ordem (`soft`); 0 = nada. */
  covered?: number;
  /** Caixa do botão em pt do palco (diagnóstico/varredura). */
  stageRect: Rect;
}

/** Alvos com área ≥ esta fração do palco não contam (ver o cabeçalho). */
export const PAUSE_IGNORE_TARGET_FRAC = 0.5;

/** Folga em volta do botão (pt do palco) ao testar os objetos. */
export const PAUSE_CLEARANCE_PT = 2;

const ORDER: readonly PauseCorner[] = ['tr', 'tl', 'bl', 'br', 'mr', 'ml', 'tc'];

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Onde fica o ❚❚ para estas caixas (pt do palco) de objetos que recebem toque. `prefer` (aditivo, W7): o canto onde
 * o botão JÁ está — se ele continua livre, fica (um botão que pula de canto enquanto o dedo vai até ele erra o toque).
 * `soft` (aditivo, W18): obstáculos de 2ª ordem (ver o cabeçalho).
 */
export function pauseSpot(
  g: PauseGeometry,
  interactive: readonly Rect[],
  prefer?: PauseCorner,
  soft: readonly Rect[] = [],
): PauseSpot {
  const safe = g.safe ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const s = g.scale || 1;
  const hgt = Math.max(g.size, g.height ?? g.size);
  const toStage = (x: number, y: number): Rect => ({
    x: (x - g.offsetX) / s,
    y: (y - g.offsetY) / s,
    w: g.size / s,
    h: hgt / s,
  });
  const top = Math.max(g.margin, safe.top);
  const right = Math.max(g.margin, safe.right);
  const left = Math.max(g.margin, safe.left);
  const bottom = Math.max(g.margin, safe.bottom);
  // 1. faixa lateral (direita) ou de cima com espaço para o botão inteiro (centrado na faixa)
  const bandX = g.viewportW - Math.max(right, (g.offsetX - g.size) / 2) - g.size;
  if (bandX >= g.viewportW - g.offsetX - 0.5 && top + hgt <= g.viewportH - bottom + 0.5)
    return { corner: 'band-right', x: bandX, y: top, onStage: false, blocked: 0, stageRect: toStage(bandX, top) };
  const bandY = Math.max(top, (g.offsetY - hgt) / 2);
  if (bandY + hgt <= g.offsetY + 0.5) {
    const x = g.viewportW - right - g.size;
    return { corner: 'band-top', x, y: bandY, onStage: false, blocked: 0, stageRect: toStage(x, bandY) };
  }
  // 2. sobre o palco: o 1º canto livre
  const stageR = g.offsetX + (g.viewportW - 2 * g.offsetX);
  const stageB = g.offsetY + (g.viewportH - 2 * g.offsetY);
  const L = Math.max(g.offsetX + g.margin, left);
  const R = Math.min(stageR - g.margin, g.viewportW - right) - g.size;
  const T = Math.max(g.offsetY + g.margin, top);
  const B = Math.min(stageB - g.margin, g.viewportH - bottom) - hgt;
  const midY = (g.viewportH - hgt) / 2;
  const midX = (g.viewportW - g.size) / 2;
  const pos: Record<string, { x: number; y: number }> = {
    tr: { x: R, y: T },
    tl: { x: L, y: T },
    bl: { x: L, y: B },
    br: { x: R, y: B },
    mr: { x: R, y: midY },
    ml: { x: L, y: midY },
    tc: { x: midX, y: T },
  };
  const pad = PAUSE_CLEARANCE_PT;
  const stageArea = ((g.viewportW - 2 * g.offsetX) / s) * ((g.viewportH - 2 * g.offsetY) / s);
  const small = (o: Rect): boolean => o.w * o.h < PAUSE_IGNORE_TARGET_FRAC * stageArea;
  const targets = interactive.filter(small);
  const others = soft.filter(small);
  let best: PauseSpot | null = null;
  const order = prefer && ORDER.includes(prefer) ? [prefer, ...ORDER.filter((c) => c !== prefer)] : ORDER;
  for (const corner of order) {
    const p = pos[corner] as { x: number; y: number };
    const r = toStage(p.x, p.y);
    const probe = { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad };
    let blocked = 0;
    for (const o of targets) blocked += overlapArea(probe, o);
    let covered = 0;
    for (const o of others) covered += overlapArea(probe, o);
    const spot: PauseSpot = { corner, x: p.x, y: p.y, onStage: true, blocked, covered, stageRect: r };
    if (blocked === 0 && covered === 0) return spot;
    // o livre de toque que tapa menos do resto; nenhum livre de toque: o de menor sobreposição (regra 3)
    if (!best || blocked < best.blocked || (blocked === best.blocked && covered < (best.covered ?? 0))) best = spot;
  }
  return best as PauseSpot;
}

/** O objeto recebe toque/clique (dele mesmo)? Mesma lista de interações do teste de toque do render. */
export function hasInteraction(o: SceneObject, choiceItems: ReadonlySet<string>): boolean {
  if (o.hit === 'none') return false;
  if (o.on?.click?.length || o.on?.hover?.length) return true;
  if (choiceItems.has(o.id)) return true;
  if (o.kind === 'control' && o.control.type === 'textInput') return true;
  if (o.kind === 'shape') {
    for (const p of o.text?.paragraphs ?? []) for (const r of p.runs ?? []) if (r.link) return true;
  }
  return false;
}

/** O mínimo da visão do render que a regra usa (testável sem montar slide). */
export interface ViewLike {
  slide: {
    advance: { tapAnywhere?: boolean };
    choices?: { items?: readonly string[] } | undefined;
    timeline?: { interactive?: readonly { trigger: string }[] } | undefined;
  };
  objects: ReadonlyMap<string, { object: SceneObject; baseBounds(): Rect }>;
}

/**
 * Caixas (pt, layout) dos objetos do slide que recebem toque. No slide de fala (`tapAnywhere`) só
 * contam os que têm `ui` (o resto é "tocar em qualquer lugar"). Filhos herdam o `ui` e a
 * interação do grupo (o toque na folha sobe até ele): basta a caixa do grupo dono.
 */
export function interactiveRects(view: ViewLike): Rect[] {
  const items = new Set(view.slide.choices?.items ?? []);
  const triggers = new Set<string>();
  for (const seq of view.slide.timeline?.interactive ?? []) triggers.add(seq.trigger);
  const tapAnywhere = view.slide.advance.tapAnywhere === true;
  const out: Rect[] = [];
  // grupos com `ui`: os filhos deles também são `ui` para o clique
  const uiGroups = new Set<string>();
  for (const h of view.objects.values()) {
    const o = h.object;
    if (o.kind === 'group' && o.ui) for (const c of descendants(o)) uiGroups.add(c);
  }
  for (const h of view.objects.values()) {
    const o = h.object;
    const interactive = hasInteraction(o, items) || triggers.has(o.id);
    if (!interactive) continue;
    if (tapAnywhere && !o.ui && !uiGroups.has(o.id) && o.kind !== 'control' && !triggers.has(o.id)) continue;
    const b = h.baseBounds();
    if (b.w > 0 || b.h > 0) out.push(b);
  }
  return out;
}

/**
 * W18 (celular-03): caixas (pt, layout) dos objetos com toque do HUD do capítulo NA TELA (`Game.hudView`). O HUD fica
 * POR CIMA de todo slide do capítulo e recebe toque também num slide de fala (o "tocar em qualquer lugar" é do slide
 * de baixo): todo objeto com interação conta, com ou sem `ui`. Antes o ❚❚ só olhava o slide e ficava por cima da
 * Mochila do Inventário (que nasce no canto de cima à direita): tocar nela abria a pausa.
 */
export function hudRects(hud: ViewLike | null | undefined): Rect[] {
  if (!hud) return [];
  return interactiveRects({
    slide: { advance: {}, choices: hud.slide.choices, timeline: hud.slide.timeline },
    objects: hud.objects,
  });
}

function descendants(o: SceneObject): string[] {
  if (o.kind !== 'group') return [];
  const out: string[] = [];
  for (const c of o.children) {
    out.push(c.id);
    out.push(...descendants(c));
  }
  return out;
}
