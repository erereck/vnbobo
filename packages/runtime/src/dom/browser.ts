/**
 * Adaptadores de navegador: entrada (teclado/ponteiro/toque/controle), transições e
 * pré-carga. Cada um devolve um `dispose()` (ciclo de vida com limpeza total).
 */
import {
  transitionDurationMs,
  type Action,
  type InputBinding,
  type Rect,
  type Slide,
  type SlideId,
  type StartZone,
  type Transition,
} from '@vnbobo/format';
import {
  FILTER_CLASS,
  NEUTRAL_VISUAL,
  inFilterScope,
  type HitResult,
  type SlideView,
  type Stage,
} from '@vnbobo/render';
import { RUNTIME_CONFIG } from '../core/config.ts';
import type { InputEvent, RunLinkRef } from '../core/input.ts';
import type { MorphPlan } from '../core/morph.ts';
import { easeInOut, nextFrame, nowMs, tween, type FrameHandle } from './frame.ts';

// F8.07: o filtro de intensidade e a vibração, pelo barril do runtime (o player liga a vibração e lê as contagens)
export {
  effectCounts,
  onEffectDecision,
  resetEffectCounts,
  type EffectCounts,
  type EffectDecision,
  type EffectMark,
} from '../core/effect-filter.ts';
export {
  attachShakeVibration,
  MOTION_ATTR,
  renderMotion,
  SHAKE_VIBRATION_MS,
  vibrationOn,
  type VibrationTarget,
} from './effect-prefs.ts';

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

/** Opções de `attachInput` (as duas primeiras são do contrato; o resto é aditivo, T10/G7b). */
export interface AttachInputOptions {
  /** Visão que recebe o toque agora (a sobreposição de pausa, quando aberta). */
  view: () => SlideView | null;
  /** Zona de início do arrasto de hover do slide atual (`Slide.touch.startZone`). */
  startZone: () => StartZone | undefined;
  /** Slide `tapAnywhere` (só `ui` recebe clique). Padrão: `view().slide.advance.tapAnywhere`. */
  uiOnly?: () => boolean;
  /** Alvo mínimo de clique em pt do palco (o jogo converte `minTouchPx` pela escala). */
  minTargetPt?: () => number;
  /** Relógio dos eventos (`InputEvent.t`). Padrão `performance.now()`. */
  now?: () => number;
  /** Onde ouvir o teclado. Padrão: a janela do palco. */
  keyTarget?: EventTarget;
  /**
   * CURSOR DE TOQUE nos slides com `startZone` (G7b): ganho e aceleração (padrão `TOUCH_CURSOR`). `false` desliga —
   * o hover no toque volta a ser o do DEDO que começa na zona (o comportamento de antes da W6).
   */
  touchCursor?: Partial<TouchCursorConfig> | false;
  /**
   * O slide atual é de MÓDULO (o 2º dedo não toma o arrasto do 1º — G7b)? Padrão: a visão atual tem
   * `Slide.module` ou `Slide.challenge.module` (o dado; quem sabe se o módulo RODA é o jogo).
   */
  exclusiveDrag?: () => boolean;
  /** Aparelho de toque ANTES do 1º toque (o cursor já aparece na entrada do labirinto). Padrão `(pointer: coarse)`. */
  coarsePointer?: () => boolean;
  /**
   * F5 (P01, arbitragem toque × arrasto): arrasto VERTICAL do dedo (toque/caneta) no palco com pelo menos
   * `RUNTIME_CONFIG.swipeMinPx` px de tela e `swipeAxisRatio` × o horizontal — sai no `pointerup` (um
   * arrasto nunca vira clique). Nunca num slide com hover por arrasto (`swipeBlocked`), de módulo
   * (`exclusiveDrag`), num labirinto (`startZone`) nem com 2 dedos.
   */
  onSwipe?: (direction: 'up' | 'down', distancePx: number) => void;
  /**
   * F6 (L02): o HUD do capítulo (`Chapter.hud`) na tela e recebendo toque agora (`null` = nenhum/oculto/pausa). O
   * toque (sem arrasto) é testado no HUD ANTES do slide: só um objeto do HUD COM interação (`on.click` ou `on.hover`)
   * o recebe — o resto do HUD é transparente e o toque passa para o slide de baixo. Num slide de fala
   * (`tapAnywhere`), tocar num botão do HUD NÃO conta como "qualquer lugar" (vai como `click` no objeto do HUD). O
   * hover do MOUSE também testa o HUD antes do slide (o do HUD dispara; um botão do HUD cobre o slide); no toque, o
   * hover de um objeto do HUD sai pelo toque nele (sem arrasto).
   */
  hud?: () => SlideView | null;
}

/**
 * O slide tem hover POR ARRASTO (F5, P01)? Objeto com `on.hover` (ou trecho com `link.hover`) que o toque
 * dispara arrastando (`hoverTouch` `drag`, o padrão): lá o arrasto vertical é do jogo, nunca `swipe`.
 */
const dragHoverMemo = new WeakMap<SlideView, boolean>();
export function hasDragHover(v: SlideView): boolean {
  let r = dragHoverMemo.get(v);
  if (r !== undefined) return r;
  r = false;
  for (const h of v.objects.values()) {
    const o = h.object;
    if ((o.on?.hoverTouch ?? 'drag') !== 'drag') continue;
    if (o.on?.hover?.length) r = true;
    else if (o.kind === 'shape' && o.text?.paragraphs.some((p) => p.runs.some((run) => run.link?.hover?.length)))
      r = true;
    if (r) break;
  }
  dragHoverMemo.set(v, r);
  return r;
}

/** Deslocamento máximo (px de tela) para um toque ainda contar como clique. */
const TAP_SLOP_PX = 12;

/**
 * VARREDURA do hover nos slides com zona de início (labirinto de hover — G7, pedido 4 da G5): entre dois quadros
 * o dedo (ou o mouse) pode andar centenas de pt — um peteleco de 300 pt em 50 ms chega em 3–6 eventos. A reta
 * entre o último ponto avaliado e o atual é testada a cada ≤ `HOVER_SWEEP_STEP_PT` pt (do palco), e o 1º objeto de
 * hover em que ela ENTRA dispara: a parede que está no caminho vence o alvo que está depois dela. Teto de amostras
 * por quadro (um arrasto de um lado ao outro do palco cabe inteiro).
 *
 * A "reta" é o TRAJETO reportado (W5): todos os pontos que o navegador entregou desde o último quadro — cada
 * `pointermove` e os eventos agrupados dele (`getCoalescedEvents`) —, não só a corda entre dois quadros. Num
 * arrasto RÁPIDO de verdade pela curva do corredor (vários eventos por quadro com a CPU lenta), a corda cortava o
 * canto e encostava na parede sem o dedo ter encostado (medido na revisão da G7: 1500 px/s no ep3 s2750); o peteleco
 * (1–4 eventos em linha reta) continua sendo pego.
 */
const HOVER_SWEEP_STEP_PT = 2;
const HOVER_SWEEP_MAX_SAMPLES = 800;
/** Teto de pontos reportados guardados entre dois quadros (quadros parados: o mais antigo sai). */
const HOVER_ROUTE_MAX_POINTS = 1024;

/**
 * Dedo que já ARRASTA (G7b, 2º dedo num slide de módulo): andou mais que `TAP_SLOP_PX` ou está na tela há pelo
 * menos isto (ms) — o dedo PARADO que segura o submarino do Bird também é um arrasto; dois toques rápidos
 * sobrepostos (os polegares na batalha) não são.
 */
const DRAG_HOLD_MS = 250;

/**
 * Cursor de toque dos labirintos de hover (G7b; pedido 7 da G5 — modelo de referência
 * `packages/modules/src/hovermaze/cursor.ts`, números na seção G5 do CONTRACT dos módulos).
 */
export interface TouchCursorConfig {
  /** Δcursor / Δdedo, em pt do palco (0 < ganho ≤ 1). Medido pela G5: 1/4 (com 1/3 a fase mais estreita do SUB já falha com σ 4 px). */
  gain: number;
  /**
   * ACELERAÇÃO opcional (a dos touchpads): o ganho sobe de `gain` até `maxGain` (≤ 1/2 recomendado) quando o dedo
   * passa de `slowPxPerMs` a `fastPxPerMs` (px de tela por ms). `maxGain` = `gain` desliga (padrão).
   */
  maxGain: number;
  slowPxPerMs: number;
  fastPxPerMs: number;
}

/** Padrão do cursor de toque (G7b): ganho 1/4, sem aceleração. */
export const TOUCH_CURSOR: Readonly<TouchCursorConfig> = {
  gain: 0.25,
  maxGain: 0.25,
  slowPxPerMs: 0.3,
  fastPxPerMs: 1.5,
};

/**
 * Evento DOM (`CustomEvent`, despachado no `stage.host`) com o cursor de toque para o player DESENHAR (G7b):
 * `detail` = `TouchCursorDetail` (pt do palco — o ponto em que o hover é testado) ou `null` (escondido). Sai só
 * quando muda (entrada no labirinto, cada movimento, pausa, saída, troca toque ↔ mouse).
 */
export const TOUCH_CURSOR_EVENT = 'nv-touchcursor';

export interface TouchCursorDetail {
  x: number;
  y: number;
}

function touchCursorConfig(o: Partial<TouchCursorConfig> | undefined): TouchCursorConfig {
  const c = { ...TOUCH_CURSOR, ...(o ?? {}) };
  const gain = Number.isFinite(c.gain) ? Math.min(1, Math.max(0.01, c.gain)) : TOUCH_CURSOR.gain;
  const maxGain = Number.isFinite(c.maxGain) ? Math.min(1, Math.max(gain, c.maxGain)) : gain;
  const slow = Math.max(0, c.slowPxPerMs);
  return { gain, maxGain, slowPxPerMs: slow, fastPxPerMs: Math.max(slow + 1e-3, c.fastPxPerMs) };
}

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'image', 'color', 'file'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

/** Ações de tecla que valem mesmo com o foco num controle de interface. */
const KEYS_OVER_UI: ReadonlySet<string> = new Set(['pause', 'dev']);

/**
 * O alvo do teclado é um controle com foco que usa as teclas (botão, link, caixa de seleção,
 * faixa, lista) ou algo da interface do player (`[data-nv-ui]`)? O `<body>` (nada focado) e o
 * palco não são.
 */
function controlOwnsKeys(target: EventTarget | null, doc: Document): boolean {
  const el = target as Element | null;
  if (!el || typeof el.closest !== 'function' || el === doc.body || el === doc.documentElement) return false;
  return el.closest('[data-nv-ui], button, a[href], input, select, textarea, [contenteditable="true"]') !== null;
}

/**
 * F8.07: a tecla é de um controle da interface com foco (ou de um campo de texto)? O player usa para o teclado da
 * apresentação comum (`core/input.ts#presentationKeyAction`) — a mesma regra do `attachInput`.
 */
export function keyOwnedByUi(target: EventTarget | null, doc: Document): boolean {
  return isTextField(doc.activeElement) || controlOwnsKeys(target, doc);
}

/** O ponto (pt do palco) está na zona de início? Objeto(s) = caixa medida (pose animada). */
export function pointInStartZone(zone: StartZone, x: number, y: number, view: SlideView | null): boolean {
  const inRect = (r: Rect): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  if (typeof zone === 'object' && !Array.isArray(zone)) return inRect(zone);
  const ids = Array.isArray(zone) ? zone : [zone];
  for (const id of ids) {
    const h = view?.get(id);
    if (h && inRect(h.measuredBounds())) return true;
  }
  return false;
}

/** Centro da zona de início (retângulo, ou o 1º objeto da lista que existir — caixa medida); `null` = nenhum. */
function startZoneCentre(zone: StartZone, view: SlideView | null): { x: number; y: number } | null {
  if (typeof zone === 'object' && !Array.isArray(zone)) return { x: zone.x + zone.w / 2, y: zone.y + zone.h / 2 };
  for (const id of Array.isArray(zone) ? zone : [zone]) {
    const h = view?.get(id);
    if (!h) continue;
    const b = h.measuredBounds();
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }
  return null;
}

/** Toque ou caneta (o cursor dos labirintos vale para os dois); tipo desconhecido não muda o modo. */
const isTouchType = (t: string): boolean => t === 'touch' || t === 'pen';

function coarsePointer(win: (Window & typeof globalThis) | null): boolean {
  try {
    return win?.matchMedia?.('(pointer: coarse)').matches === true;
  } catch {
    return false;
  }
}

type Pt = { x: number; y: number };
const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

function linkOf(hit: HitResult | null): RunLinkRef | undefined {
  return hit?.link ? { paragraph: hit.link.paragraph, run: hit.link.run } : undefined;
}

interface Gesture {
  id: number;
  touch: boolean;
  startClientX: number;
  startClientY: number;
  moved: boolean;
  /** Último ponto do dono (pt do palco e px do cliente) e o instante dele (`timeStamp` do evento). */
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  t: number;
  /** Quando desceu (relógio `now`) — o dedo parado há `DRAG_HOLD_MS` também arrasta. */
  downAt: number;
  /** A visão do hover deste gesto — passa à do slide novo quando o slide troca no meio (o hover recomeça nela). */
  view: SlideView | null;
  /**
   * A visão em que o dedo DESCEU (nunca muda): o clique só sai se o `pointerup` cair nela. V08 (4) (W13 onda 2): o
   * gesto que desceu durante a transição de entrada (a visão era a do slide antigo) e subiu depois dela não vira
   * clique no slide novo — antes o `view` acima já tinha passado ao slide novo pelo hover e o clique saía.
   */
  startView: SlideView | null;
  /** Hover permitido neste gesto (toque: começou na zona de início, se houver). */
  hover: boolean;
  /**
   * F5 (P01): houve OUTRO dedo no palco durante este gesto (desceu com outro já na tela, um convidado desceu,
   * ou o gesto foi devolvido por `handBack`) — gesto de 2 dedos (pinça, rolagem) nunca vira `swipe`. Gesto
   * novo com o palco vazio começa sem a marca.
   */
  multi: boolean;
}

/** Um dedo (toque/caneta) no palco — o do gesto e os outros (2º dedo). */
interface Finger {
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  t: number;
  /** O hover valia para ele quando desceu (zona de início). */
  hover: boolean;
  view: SlideView | null;
  /**
   * CONVIDADO (G7b): desceu com outro dedo arrastando num slide de módulo — não toma o gesto; o toque dele (sem
   * arrasto) só vale em objeto com ação de clique (o placar que pausa).
   */
  guest: boolean;
  startClientX: number;
  startClientY: number;
  moved: boolean;
}

/** Cursor de toque do labirinto na tela (pt do palco). `armed` = um dedo desceu NESTE slide (só então conduz). */
interface TouchCursorState {
  x: number;
  y: number;
  view: SlideView;
  armed: boolean;
}

/**
 * Traduz eventos do DOM em `InputEvent`s (regras normativas: `core/input.ts` e o topo de
 * `@vnbobo/format/src/types/objects.ts`):
 * - teclas pelas `bindings` (`KeyboardEvent.code`; uma tecla = uma ação); com campo de texto
 *   focado, nenhuma tecla vira ação; com o foco num controle (botão/caixa/faixa do player,
 *   `[data-nv-ui]`), só `pause`/`dev` viram ação — o resto é do controle (Enter/Espaço ativam);
 * - clique/toque → `pointer` + `click` com o objeto do `view.hitTest` (objeto pintado mais de
 *   cima; `ui` em slides `tapAnywhere`; ampliação só para clique);
 * - "passar o mouse" no toque = arrastar o dedo: com o ponteiro PRESSIONADO, o hover é
 *   reavaliado a CADA QUADRO (alvo em movimento dispara com o dedo parado), usando a pose
 *   ANIMADA; o gesto precisa ter começado na `startZone` do slide (objeto, lista ou
 *   retângulo) e TERMINA na troca de slide (novo arrasto = novo começo na zona nova);
 *   `touch-action: none` no palco;
 * - nos slides com `startZone` (labirinto), o hover VARRE o trajeto reportado desde o último ponto avaliado no
 *   mesmo gesto (ou no mesmo trajeto do mouse dentro do palco): um peteleco não atravessa as paredes (G7);
 * - CURSOR DE TOQUE nos slides com `startZone` (G7b; pedido 7 da G5 — DECISOES #8 "labirinto com avatar
 *   arrastado"): no toque/caneta o ponto do hover NÃO é o dedo, é um CURSOR que nasce no centro da zona de início a
 *   cada entrada no slide e anda RELATIVO ao dedo (Δcursor = ganho × Δdedo, pt do palco — `TOUCH_CURSOR`), preso no
 *   palco, como num touchpad: o dedo que desce em qualquer lugar não o move, levantar não o move, o próximo arrasto
 *   continua dele (o trajeto do cursor é contínuo e VARRIDO — sem teletransporte), e o hover é avaliado nele a CADA
 *   quadro, com ou sem dedo na tela. A zona de início deixa de ser alvo do dedo. O toque sem arrasto (≤ 12 px)
 *   continua sendo CLIQUE no ponto do DEDO. Trocar de slide põe o cursor no centro da zona nova e só um dedo que
 *   DESCER nele o conduz (o arrasto que vinha do slide anterior acaba). O player o desenha (`TOUCH_CURSOR_EVENT`).
 *   Liga com o 1º toque/caneta (ou já na entrada, em aparelho `(pointer: coarse)`); o MOUSE o desliga — no mouse nada
 *   muda;
 * - MOUSE nos slides com `startZone` (G7b; pedido 8 da G5): o ponto do hover fica PRESO no palco (fora dele — faixas,
 *   botões do player, fora da página — vale o ponto da BORDA mais próximo, varrido como os outros: o cursor do
 *   PowerPoint em tela cheia não sai do slide) e o trajeto NÃO zera na troca de slide nem ao sair do palco: o 1º
 *   ponto depois de carregar/trocar de slide é varrido desde a última posição conhecida do mouse (sem nenhuma, desde
 *   o centro da zona de início);
 * - um gesto por vez: o dedo que DESCE por último fica com o gesto (o 2º dedo que toca o placar/botão do slide
 *   age); quando ele sai e outro dedo continua no palco, o gesto VOLTA para esse dedo (sem clique ao soltar; a
 *   posição dele chega no próximo movimento ou em 2 quadros) — antes o dedo que ficou não guiava mais até ser
 *   solto e posto de novo (revisão da G4: o Bird morria com um 2º dedo acidental). Nos labirintos o dedo que
 *   volta não tem hover (andou sem ser avaliado: recomeça na zona);
 * - 2º dedo num slide de MÓDULO com o 1º ARRASTANDO (G7b; pedidos 6 da G2 e 7 da G4 — opção (b)): o 2º dedo NÃO
 *   toma o gesto (o módulo não vê salto nenhum: o avatar/submarino segue o 1º, que continua guiando quando o 2º
 *   sai); o toque dele (sem arrasto) vira `click` só num objeto com ação de clique de verdade (o placar `Pontos`
 *   que pausa; os botões do player — ❚❚, controles — nem passam por aqui) e nunca vira "qualquer lugar" nem toque
 *   do módulo (o módulo só vê UM ponteiro: o do arrasto);
 * - botão Voltar do Android / Esc → `pause`.
 *
 * Detalhes (T10):
 * - O clique sai no `pointerup` de um toque que não arrastou (≤ `TAP_SLOP_PX` px); um arrasto
 *   nunca vira clique. Mouse: hover sem botão pressionado (como no PowerPoint) e sem zona de
 *   início; toque/caneta: hover só arrastando (`hoverTouch: 'drag'`, padrão) ou tocando
 *   (`'tap'`); `'none'` ignora. O hover dispara ao ENTRAR num objeto (`hoverEnter`); sair e
 *   voltar dispara de novo.
 * - Campo de texto nativo (`.nv-input`): o toque nele não passa pelo teste de toque nem conta
 *   como "qualquer lugar"; o texto CONFIRMADO (evento `change`: Enter ou sair do campo) vira
 *   `{ type: 'text' }`. Tocar fora de um campo focado tira o foco ANTES do clique (o valor chega
 *   antes da ação do botão que o lê). Enter no campo confirma e fecha o teclado.
 * - O botão Voltar do Android é do player (histórico do navegador), não daqui.
 */
export function attachInput(
  stage: Stage,
  bindings: Readonly<Record<string, InputBinding>>,
  sink: (e: InputEvent) => void,
  opts: AttachInputOptions,
): () => void {
  const host = stage.host;
  const doc = host.ownerDocument;
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const keyTarget: EventTarget = opts.keyTarget ?? win ?? doc;
  const now = opts.now ?? nowMs;
  const keyAction = new Map<string, string>();
  for (const [action, b] of Object.entries(bindings))
    for (const k of b.keys) if (!keyAction.has(k)) keyAction.set(k, action);
  const heldKeys = new Map<string, string>();
  let gesture: Gesture | null = null;
  /** Mouse dentro do palco (hover sem botão) — nos labirintos, também fora dele (preso na borda). */
  let mouse: { x: number; y: number; view: SlideView | null } | null = null;
  let lastHover: string | null = null;
  /**
   * Último ponto em que o hover foi avaliado (pt do palco) — a varredura dos labirintos parte dele. Só vale na
   * mesma visão e no mesmo gesto (ou no mesmo trajeto do mouse/cursor): novo toque, fim do gesto e troca de slide
   * recomeçam do ponto atual (no mouse e no cursor, do último ponto conhecido — G7b).
   */
  let trail: { x: number; y: number; view: SlideView } | null = null;
  /** Pontos reportados (gesto, mouse ou cursor) desde a última avaliação do hover — o trajeto que a varredura segue. */
  let route: { x: number; y: number }[] = [];
  /** Dedos (toque/caneta) no palco agora, o do gesto incluído, na ordem em que desceram. */
  const fingers = new Map<number, Finger>();
  /** Gesto devolvido a um dedo que ficou: a posição dele ainda não foi enviada (vai no movimento ou em 2 quadros). */
  let handBackPending: FrameHandle | null = null;
  let loop: FrameHandle | null = null;
  let disposed = false;
  // ---- G7b: cursor de toque, mouse preso no palco, 2º dedo
  const cursorCfg = opts.touchCursor === false ? null : touchCursorConfig(opts.touchCursor);
  const stageW = Number.parseFloat(stage.layer.style.width) || 960;
  const stageH = Number.parseFloat(stage.layer.style.height) || 540;
  let cursor: TouchCursorState | null = null;
  /** O toque está em uso (o cursor aparece nos labirintos): liga no toque/caneta, desliga no mouse. */
  let touchMode = opts.coarsePointer ? opts.coarsePointer() : coarsePointer(win);
  /** Último ponto do mouse avaliado (ou visto fora do palco) — de onde o mouse "continua" num labirinto. */
  let mouseAt: Pt | null = null;
  /** O que o player desenhou por último (`TOUCH_CURSOR_EVENT` só sai quando muda). */
  let drawn = '';

  const uiOnly = (v: SlideView): boolean => (opts.uiOnly ? opts.uiOnly() : v.slide.advance.tapAnywhere === true);
  const exclusiveDrag = (v: SlideView): boolean =>
    opts.exclusiveDrag ? opts.exclusiveDrag() : v.slide.module !== undefined || v.slide.challenge?.module !== undefined;
  /** O slide na tela é um labirinto (`touch.startZone`; sem pausa por cima)? */
  const mazeView = (): boolean => opts.view() !== null && opts.startZone() !== undefined;
  const clampToStage = (p: Pt): Pt => ({
    x: Math.min(stageW, Math.max(0, p.x)),
    y: Math.min(stageH, Math.max(0, p.y)),
  });

  const onKeyDown = (e: Event): void => {
    const ke = e as KeyboardEvent;
    if (isTextField(doc.activeElement)) return;
    const action = keyAction.get(ke.code);
    if (!action) return;
    // tecla num controle com foco (botão do player, caixa de seleção, faixa de volume): é DELE
    // (Enter/Espaço ativam o botão — sem o `preventDefault` daqui); só a pausa e o painel dev
    // continuam valendo (Esc fecha a pausa com o foco no "Continuar")
    if (controlOwnsKeys(ke.target, doc) && !KEYS_OVER_UI.has(action)) return;
    ke.preventDefault();
    if (ke.repeat || heldKeys.has(ke.code)) return;
    heldKeys.set(ke.code, action);
    sink({ type: 'action', action, down: true, t: now() });
  };
  const onKeyUp = (e: Event): void => {
    const ke = e as KeyboardEvent;
    const action = heldKeys.get(ke.code);
    if (!action) return;
    heldKeys.delete(ke.code);
    sink({ type: 'action', action, down: false, t: now() });
  };
  const releaseKeys = (): void => {
    for (const action of heldKeys.values()) sink({ type: 'action', action, down: false, t: now() });
    heldKeys.clear();
  };

  const hoverKey = (hit: HitResult | null): string | null =>
    hit ? `${hit.target.id}${hit.link ? `#${hit.link.paragraph}.${hit.link.run}` : ''}` : null;

  /**
   * F6 (L02): o HUD do capítulo está POR CIMA do slide — um objeto do HUD com interação no ponto fica com o ponteiro.
   * Mouse: o hover dele vale como o de um objeto do slide (e um botão do HUD só de clique cobre o hover do slide de
   * baixo). Toque: o HUD não faz hover por arrasto (o TOQUE no objeto do HUD dispara o hover dele — `hudTap`), mas
   * cobre o slide do mesmo jeito. `undefined` = nada do HUD com interação no ponto (o slide decide).
   */
  const hudHoverAt = (x: number, y: number, touch: boolean): HitResult | null | undefined => {
    const hv = opts.hud?.();
    if (!hv) return undefined;
    const hh = hv.hitTest(x, y, { interaction: 'hover' });
    if (hh) return touch ? null : hh;
    return hv.hitTest(x, y, { interaction: 'click' }) ? null : undefined;
  };

  /** O último hover foi num objeto do HUD que continua na tela (o HUD não troca com o slide: não dispara de novo). */
  const hoverOnHud = (): boolean => {
    if (lastHover === null) return false;
    const hv = opts.hud?.();
    return !!hv && hv.get(lastHover.split('#')[0] ?? '') !== undefined;
  };

  /** Objeto de hover num ponto (pt do palco), com as regras do toque e dos itens de `choices`. */
  const hoverHitAt = (v: SlideView, x: number, y: number, touch: boolean): HitResult | null => {
    const onHud = hudHoverAt(x, y, touch);
    if (onHud !== undefined) return onHud;
    let hit = v.hitTest(x, y, { interaction: 'hover' });
    if (hit && touch && (hit.target.object.on?.hoverTouch ?? 'drag') !== 'drag') hit = null;
    // mouse em cima de um item de `choices` o seleciona (FORMATO §5.7), mesmo sem `on.hover`
    // (os itens do Salve só têm `click`): o teste de toque de HOVER não os devolve
    const items = v.slide.choices?.items;
    if (!hit && !touch && items?.length) {
      const c = v.hitTest(x, y, { interaction: 'click' });
      if (c && !c.link && items.includes(c.target.id)) hit = c;
    }
    return hit;
  };

  /** O hover passou por `hit`: dispara ao ENTRAR num objeto (sair e voltar dispara de novo). Disparou? */
  const enterHover = (hit: HitResult | null): boolean => {
    const key = hoverKey(hit);
    if (key === lastHover) return false;
    lastHover = key;
    if (!hit) return false;
    const link = linkOf(hit);
    sink(
      link
        ? { type: 'hoverEnter', object: hit.target.id, link, t: now() }
        : { type: 'hoverEnter', object: hit.target.id, t: now() },
    );
    return true;
  };

  /** Avisa o player onde desenhar o cursor de toque (só quando muda). */
  const drawCursor = (c: TouchCursorState | null): void => {
    const key = c ? `${c.x.toFixed(2)},${c.y.toFixed(2)}` : '';
    if (key === drawn) return;
    drawn = key;
    const detail: TouchCursorDetail | null = c ? { x: c.x, y: c.y } : null;
    const Ctor = win?.CustomEvent ?? (typeof CustomEvent === 'function' ? CustomEvent : null);
    if (Ctor) host.dispatchEvent(new Ctor(TOUCH_CURSOR_EVENT, { detail }));
  };

  /**
   * O cursor de toque vale AGORA (toque em uso, labirinto, sem pausa)? Na entrada de um slide (visão nova) ele
   * nasce no centro da zona de início — e o trajeto recomeça ali. Desenha (ou esconde). Devolve o cursor ativo.
   */
  const activeCursor = (): TouchCursorState | null => {
    const v = opts.view();
    const zone = cursorCfg && touchMode && v ? opts.startZone() : undefined;
    let active: TouchCursorState | null = null;
    if (v && zone !== undefined) {
      if (!cursor || cursor.view !== v) {
        const c = startZoneCentre(zone, v);
        if (c) {
          const p = clampToStage(c);
          cursor = { x: p.x, y: p.y, view: v, armed: false };
          trail = { x: p.x, y: p.y, view: v };
          route = [];
          lastHover = null;
          // um dedo que vinha do slide anterior não faz hover aqui (nem conduz: `armed` só com um dedo novo)
          if (gesture) gesture.hover = false;
        }
      }
      if (cursor && cursor.view === v) active = cursor;
    }
    drawCursor(active);
    return active;
  };

  /** Liga/desliga o modo toque (o cursor dos labirintos): cada fonte recomeça o próprio trajeto. */
  const setTouchMode = (on: boolean): void => {
    if (touchMode === on) return;
    touchMode = on;
    trail = null;
    route = [];
    lastHover = null;
    if (on) ensureLoop();
    else activeCursor();
  };

  /** Reavalia o hover no ponto (um quadro); nos labirintos, varre o trajeto desde o último ponto avaliado. */
  const evaluateHover = (): void => {
    const v = opts.view();
    const cur = activeCursor();
    const zone = v ? opts.startZone() : undefined;
    const maze = zone !== undefined;
    let x: number;
    let y: number;
    let touch: boolean;
    let isMouse = false;
    let from: Pt | null = null;
    if (cur) {
      // cursor de toque: o ponto é ELE, com ou sem dedo na tela; o trajeto dele é contínuo
      ({ x, y } = cur);
      touch = true;
      if (trail && trail.view === v) from = trail;
    } else if (gesture) {
      if (gesture.view !== v) {
        // trocou de slide: o gesto acabou (novo arrasto = novo começo na zona nova)
        gesture.hover = false;
        gesture.view = v;
        lastHover = null;
        trail = null;
        route = [];
      }
      if (!gesture.hover) return;
      ({ x, y, touch } = gesture);
      isMouse = !touch;
      if (maze && v) from = trail && trail.view === v ? trail : isMouse ? (mouseAt ?? startZoneCentre(zone, v)) : null;
    } else if (mouse) {
      if (mouse.view !== v) {
        mouse.view = v;
        // F6: parado em cima de um objeto do HUD (que fica entre os slides), o hover dele não dispara de novo
        if (!hoverOnHud()) lastHover = null;
        // labirinto: o mouse CONTINUA de onde estava (pedido 8b) — o trajeto não zera
        if (!maze) {
          trail = null;
          route = [];
        }
      }
      ({ x, y } = mouse);
      touch = false;
      isMouse = true;
      if (maze && v) from = trail && trail.view === v ? trail : (mouseAt ?? startZoneCentre(zone, v));
    } else return;
    const reported = route;
    route = [];
    if (!v) return;
    if (maze) ({ x, y } = clampToStage({ x, y }));
    if (from) {
      // o trajeto: o último ponto avaliado → cada ponto reportado → o ponto atual; passo uniforme ≤ 2 pt (nos
      // labirintos, preso no palco: fora dele vale o ponto da borda — pedido 8a)
      const pts: Pt[] = [from, ...reported, { x, y }].map(clampToStage);
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1] as Pt, pts[i] as Pt);
      const n = Math.min(HOVER_SWEEP_MAX_SAMPLES, Math.ceil(total / HOVER_SWEEP_STEP_PT));
      const step = n > 0 ? total / n : 0;
      let seg = 1;
      let segStart = 0;
      let segLen = dist(pts[0] as Pt, pts[1] as Pt);
      for (let k = 1; k < n; k++) {
        const s = k * step;
        while (seg < pts.length - 1 && s > segStart + segLen) {
          segStart += segLen;
          seg++;
          segLen = dist(pts[seg - 1] as Pt, pts[seg] as Pt);
        }
        const a = pts[seg - 1] as Pt;
        const b = pts[seg] as Pt;
        const f = segLen > 0 ? Math.min(1, (s - segStart) / segLen) : 1;
        const px = a.x + (b.x - a.x) * f;
        const py = a.y + (b.y - a.y) * f;
        if (enterHover(hoverHitAt(v, px, py, touch))) {
          // para no 1º objeto em que o trajeto entrou (a ação dele costuma trocar de slide — a parede volta ao
          // começo); o resto (os pontos reportados depois deste trecho) é varrido no próximo quadro, daqui
          trail = { x: px, y: py, view: v };
          route = pts.slice(seg, pts.length - 1);
          if (isMouse) mouseAt = { x: px, y: py };
          return;
        }
      }
    }
    trail = { x, y, view: v };
    if (isMouse) mouseAt = { x, y };
    enterHover(hoverHitAt(v, x, y, touch));
  };

  /** Os pontos que o navegador reportou neste movimento: os agrupados num quadro também (`getCoalescedEvents`). */
  const reportedPoints = (pe: PointerEvent): readonly PointerEvent[] => {
    const grouped = typeof pe.getCoalescedEvents === 'function' ? pe.getCoalescedEvents() : [];
    return grouped.length ? grouped : [pe];
  };

  /**
   * Guarda os pontos que o navegador reportou neste movimento para a varredura seguir o trajeto; devolve o ponto
   * do próprio evento.
   */
  const recordRoute = (pe: PointerEvent): Pt => {
    for (const ce of reportedPoints(pe)) route.push(stage.toStage(ce.clientX, ce.clientY));
    if (route.length > HOVER_ROUTE_MAX_POINTS) route.splice(0, route.length - HOVER_ROUTE_MAX_POINTS);
    return stage.toStage(pe.clientX, pe.clientY);
  };

  /**
   * O dedo dono do gesto andou: o cursor anda ganho × Δdedo (pt do palco) a cada ponto reportado, preso no palco;
   * o trajeto do CURSOR vai para a varredura. Devolve o ponto do dedo (a amostra de ponteiro continua sendo o dedo).
   */
  const moveCursor = (cur: TouchCursorState, g: Gesture, pe: PointerEvent): Pt => {
    const cfg = cursorCfg as TouchCursorConfig;
    let prev: Pt = { x: g.x, y: g.y };
    let pcx = g.clientX;
    let pcy = g.clientY;
    let pt = g.t;
    for (const ce of reportedPoints(pe)) {
      const q = stage.toStage(ce.clientX, ce.clientY);
      let gain = cfg.gain;
      if (cfg.maxGain > cfg.gain) {
        const dt = ce.timeStamp - pt;
        const speed = dt > 0 ? Math.hypot(ce.clientX - pcx, ce.clientY - pcy) / dt : 0;
        const f = Math.min(1, Math.max(0, (speed - cfg.slowPxPerMs) / (cfg.fastPxPerMs - cfg.slowPxPerMs)));
        gain = cfg.gain + (cfg.maxGain - cfg.gain) * f;
      }
      cur.x = Math.min(stageW, Math.max(0, cur.x + gain * (q.x - prev.x)));
      cur.y = Math.min(stageH, Math.max(0, cur.y + gain * (q.y - prev.y)));
      route.push({ x: cur.x, y: cur.y });
      prev = q;
      pcx = ce.clientX;
      pcy = ce.clientY;
      pt = ce.timeStamp;
    }
    if (route.length > HOVER_ROUTE_MAX_POINTS) route.splice(0, route.length - HOVER_ROUTE_MAX_POINTS);
    drawCursor(cur);
    return stage.toStage(pe.clientX, pe.clientY);
  };

  const ensureLoop = (): void => {
    if (loop || disposed) return;
    const tick = (): void => {
      loop = null;
      if (disposed) return;
      evaluateHover();
      // com o toque em uso o laço continua (o cursor nasce na entrada do labirinto e é avaliado a cada quadro)
      if ((gesture && gesture.hover) || mouse || (cursorCfg && touchMode)) loop = nextFrame(win, tick);
    };
    loop = nextFrame(win, tick);
  };

  /**
   * Texto CONFIRMADO de um campo nativo → `{ type: 'text' }` (uma vez por valor; o valor inicial,
   * posto pelo jogo em `defaultValue`, não conta). Chamado no `change`, no Enter e — de forma
   * explícita — quando um toque no palco tira o foco do campo: nem todo navegador/teclado de
   * celular dispara `change` no blur, e o botão "ok" precisa ler a variável já atualizada.
   */
  const committed = new WeakMap<HTMLInputElement, string>();
  const commit = (input: HTMLInputElement): void => {
    const last = committed.get(input) ?? input.defaultValue;
    if (last === input.value) return;
    committed.set(input, input.value);
    const owner = input.closest('[data-nv-id]') as HTMLElement | null;
    const id = owner?.dataset['nvId'];
    if (id) sink({ type: 'text', target: id, value: input.value, t: now() });
  };

  const ownField = (target: EventTarget | null): Element | null => {
    const el = target as Element | null;
    if (!el || typeof el.closest !== 'function') return null;
    return el.closest('input, textarea, select, button, a, [data-nv-ui]');
  };
  /** Fim do último toque que o AJUSTE DE TOQUE do navegador puxou para um campo nativo. */
  let retargetedUntil = -Infinity;

  /** O dono do gesto já arrasta (andou, ou está parado na tela há `DRAG_HOLD_MS`)? */
  const isDragging = (g: Gesture): boolean => g.moved || now() - g.downAt >= DRAG_HOLD_MS;

  const onPointerDown = (e: Event): void => {
    const pe = e as PointerEvent;
    const field = ownField(pe.target);
    if (field) {
      // O ajuste de toque do Chromium puxa um toque PERTO de um campo nativo para ele (os objetos
      // do slide têm `pointer-events: none`, o campo é o único alvo "tocável" por perto). Fora da
      // caixa do campo, o toque é do palco (ex.: o botão "ok" logo abaixo da senha no ep3).
      const r = field.getBoundingClientRect();
      const inside =
        pe.clientX >= r.left - 1 && pe.clientX <= r.right + 1 && pe.clientY >= r.top - 1 && pe.clientY <= r.bottom + 1;
      if (inside || !field.classList.contains('nv-input') || !host.contains(field)) {
        // toque de verdade no campo (ou na interface): o foco é dele
        retargetedUntil = -Infinity;
        return;
      }
      retargetedUntil = Infinity;
    }
    if (pe.pointerType === 'mouse' && pe.button !== 0) return;
    // tocar fora de um campo focado o confirma ANTES do clique (o botão "ok" lê a variável)
    const active = doc.activeElement as HTMLElement | null;
    if (active && isTextField(active) && host.contains(active)) {
      if (active.classList.contains('nv-input')) commit(active as HTMLInputElement);
      active.blur();
    }
    pe.preventDefault();
    try {
      host.setPointerCapture?.(pe.pointerId);
    } catch {
      // ponteiro já liberado
    }
    const p = stage.toStage(pe.clientX, pe.clientY);
    const touch = pe.pointerType !== 'mouse';
    if (isTouchType(pe.pointerType)) setTouchMode(true);
    else if (!touch) setTouchMode(false);
    const v = opts.view();
    const cur = touch ? activeCursor() : null;
    let hover = true;
    /** F5 (P01): já havia dedo no palco — este gesto é de 2 dedos (nunca `swipe`). */
    let multi = false;
    if (touch) {
      // o 1º dedo (primário) desce sem nenhum outro na tela: limpa restos de dedos que não avisaram a saída
      if (pe.isPrimary) fingers.clear();
      multi = fingers.size > 0;
      // o gesto em curso também passa a ser de 2 dedos (vale para o convidado abaixo e para quem continuar)
      if (multi && gesture?.touch) gesture.multi = true;
      const finger: Finger = {
        x: p.x,
        y: p.y,
        clientX: pe.clientX,
        clientY: pe.clientY,
        t: pe.timeStamp,
        hover: false,
        view: v,
        guest: false,
        startClientX: pe.clientX,
        startClientY: pe.clientY,
        moved: false,
      };
      // 2º dedo num slide de MÓDULO com o 1º arrastando: CONVIDADO — o gesto (e o avatar) continua com o 1º (também
      // se o 1º vinha do slide anterior: o módulo já o segue)
      if (
        gesture?.touch &&
        gesture.id !== pe.pointerId &&
        fingers.has(gesture.id) &&
        !cur &&
        v &&
        isDragging(gesture) &&
        exclusiveDrag(v)
      ) {
        finger.guest = true;
        fingers.set(pe.pointerId, finger);
        return;
      }
      if (cur) {
        // o dedo não faz hover: o cursor faz
        hover = false;
      } else {
        const zone = opts.startZone();
        hover = zone === undefined || pointInStartZone(zone, p.x, p.y, v);
      }
      finger.hover = hover;
      fingers.set(pe.pointerId, finger);
    }
    cancelHandBack();
    gesture = {
      id: pe.pointerId,
      touch,
      startClientX: pe.clientX,
      startClientY: pe.clientY,
      moved: false,
      x: p.x,
      y: p.y,
      clientX: pe.clientX,
      clientY: pe.clientY,
      t: pe.timeStamp,
      downAt: now(),
      view: v,
      startView: v,
      hover,
      multi,
    };
    if (cur) {
      // o dedo novo conduz o cursor (relativo: nada salta); o trajeto do cursor continua de onde estava
      cur.armed = true;
    } else if (touch || !mazeView()) {
      // gesto novo: a varredura começa no ponto do toque (o dedo que levanta e desce noutro lugar não "anda"). O
      // botão do MOUSE num labirinto não recomeça nada: o trajeto do mouse continua (apertar não teletransporta)
      trail = null;
      route = [];
      if (touch) lastHover = null;
    }
    sink({ type: 'pointer', sample: { x: p.x, y: p.y, down: true, touch }, t: now() });
    if (hover) {
      evaluateHover();
      ensureLoop();
    }
  };

  const onPointerMove = (e: Event): void => {
    const pe = e as PointerEvent;
    const finger = fingers.get(pe.pointerId);
    if (finger?.guest) {
      // convidado: só a posição (e se arrastou — então não é toque)
      const p = stage.toStage(pe.clientX, pe.clientY);
      Object.assign(finger, { x: p.x, y: p.y, clientX: pe.clientX, clientY: pe.clientY, t: pe.timeStamp });
      if (Math.hypot(pe.clientX - finger.startClientX, pe.clientY - finger.startClientY) > TAP_SLOP_PX)
        finger.moved = true;
      return;
    }
    if (gesture && gesture.id === pe.pointerId) {
      const cur = gesture.touch ? activeCursor() : null;
      let p: Pt;
      if (cur?.armed) p = moveCursor(cur, gesture, pe);
      // só o trajeto que a varredura vai usar é guardado (gesto com hover; com o cursor, só o trajeto DELE)
      else p = gesture.hover && !cur ? recordRoute(pe) : stage.toStage(pe.clientX, pe.clientY);
      if (finger) Object.assign(finger, { x: p.x, y: p.y, clientX: pe.clientX, clientY: pe.clientY, t: pe.timeStamp });
      gesture.x = p.x;
      gesture.y = p.y;
      gesture.clientX = pe.clientX;
      gesture.clientY = pe.clientY;
      gesture.t = pe.timeStamp;
      if (Math.hypot(pe.clientX - gesture.startClientX, pe.clientY - gesture.startClientY) > TAP_SLOP_PX)
        gesture.moved = true;
      // gesto devolvido: a posição chega agora (sem esperar os 2 quadros)
      cancelHandBack();
      sink({ type: 'pointer', sample: { x: p.x, y: p.y, down: true, touch: gesture.touch }, t: now() });
      return;
    }
    if (finger) {
      // 2º dedo que não é (mais) o gesto: só a posição, para o gesto voltar a ele no lugar certo
      const p = stage.toStage(pe.clientX, pe.clientY);
      Object.assign(finger, { x: p.x, y: p.y, clientX: pe.clientX, clientY: pe.clientY, t: pe.timeStamp });
      return;
    }
    if (pe.pointerType === 'mouse') {
      const p = recordRoute(pe);
      mouse = { x: p.x, y: p.y, view: mouse?.view ?? opts.view() };
      sink({ type: 'pointer', sample: { x: p.x, y: p.y, down: false, touch: false }, t: now() });
      ensureLoop();
    }
  };

  const cancelHandBack = (): void => {
    handBackPending?.cancel();
    handBackPending = null;
  };

  /**
   * O dono do gesto saiu e outro dedo continua no palco: o gesto VOLTA para ele (o último que desceu). Sem clique
   * ao soltar (`moved`); nos labirintos sem hover (o dedo andou sem ser avaliado: recomeça na zona) — com o cursor
   * de toque, ele passa a conduzir o cursor (relativo). A posição dele vai no próximo movimento ou daqui a 2
   * quadros, nunca no mesmo quadro do clique do dedo que saiu (os `taps()` dos módulos usam o ponteiro do quadro).
   * Convidados (2º dedo num módulo) nunca recebem o gesto: o módulo não vê o salto até eles.
   */
  const handBack = (): void => {
    let next: [number, Finger] | null = null;
    for (const entry of fingers) if (!entry[1].guest) next = entry;
    if (!next) return;
    const [id, f] = next;
    const v = opts.view();
    const hover = f.hover && f.view === v && opts.startZone() === undefined;
    gesture = {
      id,
      touch: true,
      startClientX: f.clientX,
      startClientY: f.clientY,
      moved: true,
      x: f.x,
      y: f.y,
      clientX: f.clientX,
      clientY: f.clientY,
      t: f.t,
      downAt: -Infinity,
      view: v,
      // o dedo desceu na visão em que ele foi registrado (`moved: true` — o devolvido nunca vira clique)
      startView: f.view,
      hover,
      // devolvido = houve 2 dedos neste gesto: nunca `swipe` (F5, P01)
      multi: true,
    };
    cancelHandBack();
    handBackPending = nextFrame(win, () => {
      handBackPending = nextFrame(win, () => {
        handBackPending = null;
        if (disposed || !gesture || gesture.id !== id) return;
        sink({ type: 'pointer', sample: { x: gesture.x, y: gesture.y, down: true, touch: true }, t: now() });
      });
    });
    if (hover) ensureLoop();
  };

  /** O cursor de toque está valendo neste slide (sem sincronizar nem desenhar)? */
  const cursorOn = (): boolean =>
    cursor !== null && cursorCfg !== null && touchMode && cursor.view === opts.view() && opts.startZone() !== undefined;

  const endGesture = (): void => {
    // o trajeto do CURSOR continua depois de levantar o dedo (o próximo traço continua dele); o do MOUSE num
    // labirinto continua depois de soltar o botão
    const keepTrail = gesture?.touch === true ? cursorOn() : gesture !== null && mazeView();
    if (gesture?.touch) {
      if (!keepTrail) lastHover = null;
    }
    // mouse que arrastou com o botão: o hover sem botão continua de onde o arrasto terminou (não do ponto
    // de antes do clique — a varredura não pode "andar" por onde o mouse não passou)
    else if (gesture && mouse) mouse = { x: gesture.x, y: gesture.y, view: mouse.view };
    gesture = null;
    if (!keepTrail) {
      trail = null;
      route = [];
    }
    cancelHandBack();
    if (retargetedUntil === Infinity) retargetedUntil = now() + 500;
  };
  /** Toque puxado para um campo: sem o clique sintético (que focaria o campo e abriria o teclado). */
  const onTouchEnd = (e: Event): void => {
    if (now() <= retargetedUntil || retargetedUntil === Infinity) e.preventDefault();
  };
  const onFocusIn = (e: Event): void => {
    const el = e.target as HTMLElement | null;
    if (now() <= retargetedUntil && el?.classList?.contains('nv-input')) el.blur();
  };

  /**
   * F6 (L02): toque/clique (sem arrasto) no HUD do capítulo — regra em `AttachInputOptions.hud`. Só o alvo EXATO
   * (sem a ampliação dos alvos pequenos: ampliar no HUD roubaria o toque de um objeto do slide de baixo, que o teste
   * do HUD não vê). `true` = o HUD ficou com o toque.
   */
  const hudTap = (p: Pt, touch: boolean): boolean => {
    const hv = opts.hud?.();
    if (!hv) return false;
    const hit = hv.hitTest(p.x, p.y, { interaction: 'click' });
    if (hit) {
      const link = linkOf(hit);
      sink(
        link
          ? { type: 'click', object: hit.target.id, link, t: now() }
          : { type: 'click', object: hit.target.id, t: now() },
      );
      return true;
    }
    // objeto do HUD só com "passar o mouse": no toque, o toque dispara o hover dele; com o mouse, o hover já disparou
    // quando ele chegou (`hudHoverAt`) — nos dois, o clique é do HUD (não passa para o slide: não avança a fala)
    const hh = hv.hitTest(p.x, p.y, { interaction: 'hover' });
    if (!hh) return false;
    if (!touch) return true;
    const hl = linkOf(hh);
    sink(
      hl
        ? { type: 'hoverEnter', object: hh.target.id, link: hl, t: now() }
        : { type: 'hoverEnter', object: hh.target.id, t: now() },
    );
    return true;
  };

  /**
   * Toque (sem arrasto) de um CONVIDADO: `click` só num objeto com ação de clique de verdade (não `unsupported` — a
   * interface do módulo, que só vê o ponteiro do arrasto); nada para "qualquer lugar".
   */
  const guestTap = (f: Finger, pe: PointerEvent): void => {
    if (f.moved) return;
    const v = opts.view();
    if (!v || v !== f.view) return;
    const p = stage.toStage(pe.clientX, pe.clientY);
    const hit = v.hitTest(p.x, p.y, {
      interaction: 'click',
      touch: true,
      minTargetPt: opts.minTargetPt?.() ?? 0,
      uiOnly: uiOnly(v),
    });
    if (!hit) return;
    const list: readonly Action[] | undefined = hit.link ? hit.link.actions : hit.target.object.on?.click;
    if (!list?.some((a) => a.do !== 'unsupported')) return;
    const link = linkOf(hit);
    sink(
      link
        ? { type: 'click', object: hit.target.id, link, t: now() }
        : { type: 'click', object: hit.target.id, t: now() },
    );
  };

  /** F5 (P01): o arrasto que terminou foi um `swipe` vertical (regra em `AttachInputOptions.onSwipe`)? */
  const maybeSwipe = (g: Gesture, pe: PointerEvent): void => {
    // 2 dedos em QUALQUER momento do gesto (pinça, rolagem — também soltando o 1º antes, ou os dois juntos) = não
    if (!opts.onSwipe || !g.touch || g.multi || fingers.size > 0) return;
    const v = opts.view();
    if (!v || v !== g.view || opts.startZone() !== undefined || exclusiveDrag(v) || hasDragHover(v)) return;
    const dx = pe.clientX - g.startClientX;
    const dy = pe.clientY - g.startClientY;
    if (Math.abs(dy) < RUNTIME_CONFIG.swipeMinPx || Math.abs(dy) < RUNTIME_CONFIG.swipeAxisRatio * Math.abs(dx)) return;
    opts.onSwipe(dy > 0 ? 'down' : 'up', Math.abs(dy));
  };

  const onPointerUp = (e: Event): void => {
    const pe = e as PointerEvent;
    const f = fingers.get(pe.pointerId);
    fingers.delete(pe.pointerId);
    if (f?.guest) {
      guestTap(f, pe);
      return;
    }
    const g = gesture;
    if (!g || g.id !== pe.pointerId) return;
    const p = stage.toStage(pe.clientX, pe.clientY);
    sink({ type: 'pointer', sample: { x: p.x, y: p.y, down: false, touch: g.touch }, t: now() });
    endGesture();
    handBack();
    if (g.moved) {
      maybeSwipe(g, pe);
      return;
    }
    const v = opts.view();
    // o dedo desceu noutra visão (V08 (4): na transição de entrada, a do slide antigo): não é clique neste slide
    if (!v || v !== g.view || v !== g.startView) return;
    // F6 (L02): o HUD do capítulo vem ANTES do slide (só objeto do HUD com interação; o resto deixa passar)
    if (hudTap(p, g.touch)) return;
    const hit = v.hitTest(p.x, p.y, {
      interaction: 'click',
      touch: g.touch,
      minTargetPt: opts.minTargetPt?.() ?? 0,
      uiOnly: uiOnly(v),
    });
    const link = linkOf(hit);
    sink(
      link && hit
        ? { type: 'click', object: hit.target.id, link, t: now() }
        : { type: 'click', object: hit?.target.id ?? null, t: now() },
    );
    // `hoverTouch: 'tap'`: tocar dispara o hover do objeto
    if (g.touch) {
      const hh = v.hitTest(p.x, p.y, { interaction: 'hover' });
      if (hh && hh.target.object.on?.hoverTouch === 'tap') {
        const hl = linkOf(hh);
        sink(
          hl
            ? { type: 'hoverEnter', object: hh.target.id, link: hl, t: now() }
            : { type: 'hoverEnter', object: hh.target.id, t: now() },
        );
      }
    }
  };

  const onPointerCancel = (e: Event): void => {
    const pe = e as PointerEvent;
    const f = fingers.get(pe.pointerId);
    fingers.delete(pe.pointerId);
    if (f?.guest) return;
    if (gesture && gesture.id === pe.pointerId) {
      sink({ type: 'pointer', sample: { x: gesture.x, y: gesture.y, down: false, touch: gesture.touch }, t: now() });
      endGesture();
      handBack();
    }
  };

  /** Labirinto com o MOUSE agora (o hover do mouse fica preso no palco, também com ele fora — pedido 8)? */
  const mouseMaze = (): boolean => mazeView() && !cursorOn();

  const onPointerLeave = (e: Event): void => {
    if ((e as PointerEvent).pointerType === 'mouse') {
      // labirinto: o mouse que sai do palco continua valendo (a janela o segue; o ponto fica preso na borda)
      if (mouseMaze()) return;
      mouse = null;
      if (!gesture) {
        lastHover = null;
        trail = null;
        route = [];
      }
    }
  };

  /**
   * Ponteiro em QUALQUER lugar da página (captura na janela): o tipo do último ponteiro liga/desliga o modo toque
   * (cursor dos labirintos) e o mouse FORA do palco (faixas, botões do player, telas) continua sendo seguido — nos
   * labirintos, como trajeto (preso na borda); fora deles, só a última posição conhecida (`mouseAt`, de onde o
   * mouse continua no próximo labirinto).
   */
  const onWindowPointer = (e: Event): void => {
    const pe = e as PointerEvent;
    if (pe.pointerType !== 'mouse') {
      if (pe.type === 'pointerdown' && isTouchType(pe.pointerType)) setTouchMode(true);
      return;
    }
    if (pe.type === 'pointermove' || pe.type === 'pointerdown') setTouchMode(false);
    if (pe.type !== 'pointermove' || gesture) return;
    const target = pe.target as Node | null;
    if (target && typeof target.nodeType === 'number' && host.contains(target)) return; // o palco cuida
    if (mouseMaze()) {
      const p = recordRoute(pe);
      mouse = { x: p.x, y: p.y, view: mouse?.view ?? opts.view() };
      ensureLoop();
    } else if (!mouse) mouseAt = stage.toStage(pe.clientX, pe.clientY);
  };

  /** Texto confirmado num campo nativo do slide. */
  const onChange = (e: Event): void => {
    const input = e.target as HTMLInputElement | null;
    if (input?.classList?.contains('nv-input')) commit(input);
  };
  const onFieldKey = (e: Event): void => {
    const ke = e as KeyboardEvent;
    const input = ke.target as HTMLInputElement | null;
    if (ke.key === 'Enter' && input?.classList?.contains('nv-input')) {
      ke.preventDefault();
      commit(input);
      input.blur();
    }
  };
  const onContextMenu = (e: Event): void => e.preventDefault();

  keyTarget.addEventListener('keydown', onKeyDown);
  keyTarget.addEventListener('keyup', onKeyUp);
  win?.addEventListener('blur', releaseKeys);
  win?.addEventListener('pointerdown', onWindowPointer, true);
  win?.addEventListener('pointermove', onWindowPointer, true);
  host.addEventListener('pointerdown', onPointerDown);
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('pointerup', onPointerUp);
  host.addEventListener('pointercancel', onPointerCancel);
  host.addEventListener('pointerleave', onPointerLeave);
  host.addEventListener('change', onChange);
  host.addEventListener('keydown', onFieldKey);
  host.addEventListener('contextmenu', onContextMenu);
  host.addEventListener('touchend', onTouchEnd, { passive: false });
  host.addEventListener('focusin', onFocusIn);
  const prevTouchAction = host.style.touchAction;
  host.style.touchAction = 'none';
  // aparelho de toque: o laço já roda (o cursor aparece na entrada do 1º labirinto, antes de qualquer toque)
  if (cursorCfg && touchMode) ensureLoop();

  return () => {
    if (disposed) return;
    disposed = true;
    loop?.cancel();
    loop = null;
    keyTarget.removeEventListener('keydown', onKeyDown);
    keyTarget.removeEventListener('keyup', onKeyUp);
    win?.removeEventListener('blur', releaseKeys);
    win?.removeEventListener('pointerdown', onWindowPointer, true);
    win?.removeEventListener('pointermove', onWindowPointer, true);
    host.removeEventListener('pointerdown', onPointerDown);
    host.removeEventListener('pointermove', onPointerMove);
    host.removeEventListener('pointerup', onPointerUp);
    host.removeEventListener('pointercancel', onPointerCancel);
    host.removeEventListener('pointerleave', onPointerLeave);
    host.removeEventListener('change', onChange);
    host.removeEventListener('keydown', onFieldKey);
    host.removeEventListener('contextmenu', onContextMenu);
    host.removeEventListener('touchend', onTouchEnd);
    host.removeEventListener('focusin', onFocusIn);
    host.style.touchAction = prevTouchAction;
    // o cursor desenhado some com a entrada
    drawCursor(null);
    heldKeys.clear();
    cancelHandBack();
    fingers.clear();
    gesture = null;
    mouse = null;
    trail = null;
    route = [];
    cursor = null;
  };
}

// ---------------------------------------------------------------------------
// Transições
// ---------------------------------------------------------------------------

type Style = CSSStyleDeclaration;

function resetStyle(el: HTMLElement): void {
  el.style.opacity = '';
  el.style.transform = '';
  el.style.clipPath = '';
  el.style.visibility = '';
  el.style.zIndex = '';
}

function overlayDiv(doc: Document, color: string, ref: HTMLElement): HTMLElement {
  const d = doc.createElement('div');
  const s: Style = d.style;
  s.position = 'absolute';
  s.left = '0';
  s.top = '0';
  s.width = ref.style.width || '100%';
  s.height = ref.style.height || '100%';
  s.background = color;
  s.pointerEvents = 'none';
  s.opacity = '0';
  return d;
}

/** Deslocamento de saída/entrada por direção de MOVIMENTO (`l` = anda para a esquerda). */
function dirOffset(dir: Transition['dir'], w: number, h: number): { x: number; y: number } {
  switch (dir) {
    case 'r':
      return { x: -w, y: 0 };
    case 'u':
      return { x: 0, y: h };
    case 'd':
      return { x: 0, y: -h };
    case 'lu':
      return { x: w, y: h };
    case 'ru':
      return { x: -w, y: h };
    case 'ld':
      return { x: w, y: -h };
    case 'rd':
      return { x: -w, y: -h };
    default:
      return { x: w, y: 0 }; // 'l' (padrão do PowerPoint)
  }
}

/** Recorte do wipe pela direção de MOVIMENTO da borda (`r` = revela da esquerda para a direita). */
function wipeClip(dir: Transition['dir'], p: number): string {
  const q = `${((1 - p) * 100).toFixed(3)}%`;
  switch (dir) {
    case 'r':
      return `inset(0 ${q} 0 0)`;
    case 'd':
      return `inset(0 0 ${q} 0)`;
    case 'u':
      return `inset(${q} 0 0 0)`;
    default:
      return `inset(0 0 0 ${q})`;
  }
}

function splitClip(dir: Transition['dir'], p: number): string {
  const q = `${((1 - p) * 50).toFixed(3)}%`;
  // `vert` = a abertura corre na horizontal (barras verticais); `horz` = na vertical
  return dir === 'vert' ? `inset(0 ${q} 0 ${q})` : `inset(${q} 0 ${q} 0)`;
}

/**
 * Executa a transição de ENTRADA de `to` (DOM): corte, esmaecer (inclusive via preto),
 * empurrar/cobrir/limpar, Morph (com `MorphPlan`), flash (respeita "reduzir flashes"),
 * exóticas → esmaecer. Duração = `transitionDurationMs(transition)` (tabelas calibráveis).
 * Resolve quando terminar; `skip()` completa na hora.
 *
 * Detalhes (T10): `to.root` deve estar montado POR CIMA de `from.root` (mesmo contêiner). Ao
 * terminar, `to.root` fica sem estilos de transição; `from` fica como estiver (o jogo o
 * descarta). `signal` abortado = completa na hora (o "skip"). Direções (`dir`) = sentido do
 * MOVIMENTO, como no PowerPoint (`push dir="u"`: o slide novo sobe de baixo). Aproximações
 * (DECISOES #19): `cover`/`pull`/`split`/`zoom`/`circle`/`dissolve` em CSS simples; `other`
 * esmaece com pelo menos `RUNTIME_CONFIG.fallbackTransitionMs`. Morph: os objetos novos
 * casados sobem para uma camada por cima (sem mudar a ordem de desenho do slide depois) e vão da
 * pose antiga à nova (centro, tamanho, rotação); os sem par entram/saem com o esmaecer do slide.
 */
/** F8.07: as transições que deslocam o slide (viram esmaecer com "Reduzir movimento"). */
export const MOVING_TRANSITIONS: ReadonlySet<string> = new Set(['morph', 'push', 'cover', 'pull', 'zoom']);

export async function runTransition(
  from: SlideView | null,
  to: SlideView,
  transition: Transition | undefined,
  opts: { morph?: MorphPlan; reduceFlashes: boolean; reduceMotion?: boolean; signal?: AbortSignal },
): Promise<void> {
  if (!transition || transition.type === 'cut') return;
  const doc = to.root.ownerDocument;
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const root = to.root;
  const signal = opts.signal;
  let ms = transitionDurationMs(transition);
  const w = root.offsetWidth || parseFloat(root.style.width) || 960;
  const h = root.offsetHeight || parseFloat(root.style.height) || 540;
  const fromRoot = from?.root ?? null;
  let type = transition.type;
  if (type === 'flash' && opts.reduceFlashes) type = 'fade';
  if (type === 'other' || type === 'dissolve') {
    type = 'fade';
    if (transition.type === 'other') ms = Math.max(ms, RUNTIME_CONFIG.fallbackTransitionMs);
  }
  if (type === 'morph' && (!from || !opts.morph)) type = 'fade';
  // F8.07: "Reduzir movimento" — o que DESLOCA o slide (Morph, empurrar, cobrir, puxar, zoom) vira esmaecer
  if (opts.reduceMotion === true && MOVING_TRANSITIONS.has(type)) type = 'fade';
  try {
    switch (type) {
      case 'fade': {
        if (transition.throughBlack && fromRoot) {
          const black = overlayDiv(doc, '#000', root);
          root.parentNode?.insertBefore(black, root);
          root.style.visibility = 'hidden';
          await tween(win, ms / 2, (p) => (black.style.opacity = String(p)), signal);
          root.style.visibility = '';
          await tween(win, ms / 2, (p) => (root.style.opacity = String(p)), signal);
          black.remove();
        } else await tween(win, ms, (p) => (root.style.opacity = String(p)), signal);
        break;
      }
      case 'push':
      case 'cover': {
        const off = dirOffset(transition.dir, w, h);
        await tween(
          win,
          ms,
          (p) => {
            const e = easeInOut(p);
            root.style.transform = `translate(${(off.x * (1 - e)).toFixed(2)}px, ${(off.y * (1 - e)).toFixed(2)}px)`;
            if (type === 'push' && fromRoot)
              fromRoot.style.transform = `translate(${(-off.x * e).toFixed(2)}px, ${(-off.y * e).toFixed(2)}px)`;
          },
          signal,
        );
        break;
      }
      case 'pull': {
        if (!fromRoot) break;
        const off = dirOffset(transition.dir, w, h);
        // o antigo sai por cima do novo
        fromRoot.style.zIndex = '1';
        await tween(
          win,
          ms,
          (p) => {
            const e = easeInOut(p);
            fromRoot.style.transform = `translate(${(-off.x * e).toFixed(2)}px, ${(-off.y * e).toFixed(2)}px)`;
          },
          signal,
        );
        fromRoot.style.visibility = 'hidden';
        break;
      }
      case 'wipe':
        await tween(win, ms, (p) => (root.style.clipPath = wipeClip(transition.dir, p)), signal);
        break;
      case 'split':
        await tween(win, ms, (p) => (root.style.clipPath = splitClip(transition.dir, p)), signal);
        break;
      case 'circle':
        await tween(win, ms, (p) => (root.style.clipPath = `circle(${(p * 75).toFixed(3)}% at 50% 50%)`), signal);
        break;
      case 'zoom':
        await tween(
          win,
          ms,
          (p) => {
            const e = easeInOut(p);
            root.style.opacity = String(e);
            root.style.transform = `scale(${(0.3 + 0.7 * e).toFixed(4)})`;
          },
          signal,
        );
        break;
      case 'flash': {
        const white = overlayDiv(doc, '#fff', root);
        root.parentNode?.appendChild(white);
        root.style.visibility = 'hidden';
        await tween(win, ms * 0.4, (p) => (white.style.opacity = String(p)), signal);
        root.style.visibility = '';
        await tween(win, ms * 0.6, (p) => (white.style.opacity = String(1 - p)), signal);
        white.remove();
        break;
      }
      case 'morph':
        await runMorph(from as SlideView, to, opts.morph as MorphPlan, ms, win, signal);
        break;
      default:
        await tween(win, ms, (p) => (root.style.opacity = String(p)), signal);
    }
  } finally {
    resetStyle(root);
  }
}

interface Pose {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

function poseOf(view: SlideView, id: string): Pose | null {
  const hd = view.get(id);
  if (!hd) return null;
  const b = hd.baseBounds();
  const o = hd.object;
  return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: Math.max(1e-3, o.w), h: Math.max(1e-3, o.h), rot: o.rot ?? 0 };
}

async function runMorph(
  from: SlideView,
  to: SlideView,
  plan: MorphPlan,
  ms: number,
  win: (Window & typeof globalThis) | null,
  signal?: AbortSignal,
): Promise<void> {
  const doc = to.root.ownerDocument;
  const root = to.root;
  // camada por cima com o mesmo referencial do slide (cópia rasa da raiz, transparente)
  const layer = root.cloneNode(false) as HTMLElement;
  layer.removeAttribute('data-nv-slide');
  layer.style.background = 'transparent';
  layer.style.backgroundColor = 'transparent';
  root.parentNode?.insertBefore(layer, root.nextSibling);
  // Filtro do Slide (Efeitos Artísticos): os objetos FILTRADOS sobem para uma cópia do contêiner `nv-filter` cujo
  // `filter:` vai do filtro de saída ao de entrada; as camadas (tom, vinheta…) sobem por cima deles e se cruzam
  const fmorph = morphFilter(doc, from.root, root, layer);
  const moved: { el: HTMLElement; mark: Comment; from: Pose; to: Pose; id: string }[] = [];
  for (const pair of plan.pairs) {
    const a = poseOf(from, pair.from);
    const b = poseOf(to, pair.to);
    const hNew = to.get(pair.to);
    const hOld = from.get(pair.from);
    if (!a || !b || !hNew) continue;
    if (hOld) hOld.el.style.visibility = 'hidden';
    const el = hNew.el;
    // só objetos de topo sobem (o par é sempre de topo); outro pai = fica no lugar
    // com filtro → sem filtro: não há contêiner de entrada; o objeto de topo que estaria no escopo do filtro de
    // SAÍDA também vai para a cópia (o `filter:` vai do de saída ao neutro, sem salto no 1º quadro)
    const filtered =
      !!fmorph &&
      (fmorph.source
        ? el.parentNode === fmorph.source
        : el.parentNode === root && fmorph.inScope(hNew.object.id, hNew.object.ui === true));
    if (el.parentNode !== root && !filtered) continue;
    const mark = doc.createComment('nv-morph');
    el.parentNode?.insertBefore(mark, el);
    if (filtered && fmorph) fmorph.box.appendChild(el);
    else layer.appendChild(el);
    moved.push({ el, mark, from: a, to: b, id: pair.to });
  }
  const apply = (p: number): void => {
    const e = easeInOut(p);
    root.style.opacity = String(e);
    fmorph?.apply(e);
    for (const m of moved) {
      const hd = to.get(m.id);
      if (!hd) continue;
      const cx = m.from.cx + (m.to.cx - m.from.cx) * e;
      const cy = m.from.cy + (m.to.cy - m.from.cy) * e;
      const w = m.from.w + (m.to.w - m.from.w) * e;
      const hh = m.from.h + (m.to.h - m.from.h) * e;
      let dr = m.from.rot - m.to.rot;
      dr = ((((dr + 180) % 360) + 360) % 360) - 180;
      hd.setVisual({
        ...NEUTRAL_VISUAL,
        tx: cx - m.to.cx,
        ty: cy - m.to.cy,
        sx: w / m.to.w,
        sy: hh / m.to.h,
        rot: dr * (1 - e),
      });
    }
  };
  try {
    await tween(win, ms, apply, signal);
  } finally {
    for (const m of moved) {
      m.mark.parentNode?.insertBefore(m.el, m.mark);
      m.mark.remove();
      to.get(m.id)?.resetVisual();
    }
    fmorph?.restore();
    layer.remove();
  }
}

/** Contêiner filtrado de uma raiz de slide (`@vnbobo/render`, `filter.ts`). */
function filterBoxOf(root: HTMLElement): HTMLElement | null {
  for (const c of root.children) if ((c as HTMLElement).classList.contains(FILTER_CLASS)) return c as HTMLElement;
  return null;
}

/** Escopo do filtro de um contêiner (lido da chave `data-nv-filter-key` = o filtro resolvido em JSON). */
function filterScopeOf(box: HTMLElement | null): 'stage' | 'all' {
  try {
    const f = JSON.parse(box?.dataset['nvFilterKey'] || '{}') as { scope?: unknown };
    return f.scope === 'all' ? 'all' : 'stage';
  } catch {
    return 'stage';
  }
}

/** Camadas do filtro de uma raiz (`data-nv-filter-layer`). */
function filterLayersOf(root: HTMLElement): HTMLElement[] {
  return [...root.children].filter((c) => (c as HTMLElement).dataset['nvFilterLayer'] !== undefined) as HTMLElement[];
}

/** O mesmo `filter:` com os valores neutros (as 8 funções na mesma ordem — o render sempre emite assim). */
function neutralFilter(css: string): string {
  return css
    .replace(/(brightness|contrast|saturate)\([^)]*\)/g, '$1(1)')
    .replace(/(sepia|grayscale|invert)\([^)]*\)/g, '$1(0)')
    .replace(/hue-rotate\([^)]*\)/g, 'hue-rotate(0deg)')
    .replace(/blur\([^)]*\)/g, 'blur(0px)');
}

/** Interpola duas listas de `filter:` de mesma forma (só os números mudam); forma diferente = a de destino. */
function lerpFilterCss(a: string, b: string, t: number): string {
  const NUM = /-?\d*\.?\d+(?:e-?\d+)?/g;
  const na = a.match(NUM) ?? [];
  const nb = b.match(NUM) ?? [];
  if (a.replace(NUM, '#') !== b.replace(NUM, '#') || na.length !== nb.length) return t < 0.5 ? a : b;
  let i = 0;
  return b.replace(NUM, () => {
    const x = Number(na[i]);
    const y = Number(nb[i]);
    i++;
    return String(Math.round((x + (y - x) * t) * 1000) / 1000);
  });
}

/**
 * Morph com Filtro do Slide: cópia rasa do contêiner de entrada (ou de saída) na camada do Morph, com o `filter:`
 * interpolado; as camadas do filtro das duas raízes SOBEM (iguais = só as de entrada, cheias; diferentes = as de
 * saída somem e as de entrada aparecem). `restore` devolve tudo ao lugar. `null` = nenhum dos dois tem filtro.
 */
function morphFilter(
  doc: Document,
  fromRoot: HTMLElement,
  toRoot: HTMLElement,
  layer: HTMLElement,
): {
  source: HTMLElement | null;
  box: HTMLElement;
  inScope(id: string, ui: boolean): boolean;
  apply(e: number): void;
  restore(): void;
} | null {
  const fromBox = filterBoxOf(fromRoot);
  const toBox = filterBoxOf(toRoot);
  if (!fromBox && !toBox) return null;
  const model = (toBox ?? fromBox) as HTMLElement;
  const box = model.cloneNode(false) as HTMLElement;
  box.style.backgroundColor = 'transparent';
  layer.appendChild(box);
  const a = fromBox?.style.filter || neutralFilter(model.style.filter);
  const b = toBox?.style.filter || neutralFilter(model.style.filter);
  const same = !!fromBox && !!toBox && fromBox.dataset['nvFilterKey'] === toBox.dataset['nvFilterKey'];
  const lifted: { el: HTMLElement; mark: Comment; opacity: string; out: boolean }[] = [];
  const lift = (el: HTMLElement, out: boolean): void => {
    const mark = doc.createComment('nv-morph-fl');
    el.parentNode?.insertBefore(mark, el);
    layer.appendChild(el);
    lifted.push({ el, mark, opacity: el.style.opacity, out });
  };
  const hidden: { el: HTMLElement; v: string }[] = [];
  if (same)
    for (const el of filterLayersOf(fromRoot)) {
      hidden.push({ el, v: el.style.visibility });
      el.style.visibility = 'hidden';
    }
  else for (const el of filterLayersOf(fromRoot)) lift(el, true);
  for (const el of filterLayersOf(toRoot)) lift(el, false);
  const scope = filterScopeOf(fromBox ?? toBox);
  return {
    source: toBox,
    box,
    // o critério do render (`inFilterScope`): `stage` deixa `ui` e `layout:*` de fora
    inScope: (id, ui) => inFilterScope({ id, ui }, scope),
    apply(e) {
      box.style.filter = lerpFilterCss(a, b, e);
      if (same) return;
      for (const l of lifted) {
        const o = Number.parseFloat(l.opacity || '1');
        l.el.style.opacity = String((l.out ? 1 - e : e) * (Number.isFinite(o) ? o : 1));
      }
    },
    restore() {
      for (const l of lifted) {
        l.el.style.opacity = l.opacity;
        l.mark.parentNode?.insertBefore(l.el, l.mark);
        l.mark.remove();
      }
      for (const h of hidden) h.el.style.visibility = h.v;
      box.remove();
    },
  };
}

// ---------------------------------------------------------------------------
// Pré-carga
// ---------------------------------------------------------------------------

/** Imagem a pré-carregar, com o tamanho em px (para estimar a memória decodificada). */
export interface PreloadImage {
  url: string;
  w: number;
  h: number;
}

export interface Preloader {
  /** Mantém em memória/decodificados o slide atual, os N próximos e os destinos das ações. */
  update(current: Slide, nextIds: readonly SlideId[]): void;
  /** Imagens decodificadas estimadas em MB (Σ w×h×4; limite `player.preload.maxDecodedMB`). */
  readonly decodedMB: number;
  dispose(): void;
}

/** Opções da pré-carga (as duas primeiras são do contrato; o resto é aditivo, T10). */
export interface PreloaderOptions {
  maxDecodedMB: number;
  images: (slide: Slide) => PreloadImage[];
  /** Carrega um slide pelo ID (a fonte de slides do jogo). Sem ele, só o slide atual conta. */
  load?: (id: SlideId) => Promise<Slide>;
  /** Cria o `<img>` de pré-carga (padrão `new Image()`). */
  createImage?: () => HTMLImageElement;
}

const MB = 1024 * 1024;

/**
 * Pré-carga com limite de memória (T10): as imagens do slide atual contam como residentes; os
 * próximos slides entram NA ORDEM de `nextIds` (prioridade) enquanto a soma estimada
 * (Σ w×h×4) couber em `maxDecodedMB`; a primeira que não couber encerra a rodada. A cada
 * `update` o que saiu da janela é liberado (`src` removido). Uma rodada nova cancela a anterior.
 */
export function createPreloader(opts: PreloaderOptions): Preloader {
  const max = Math.max(0, opts.maxDecodedMB);
  const cache = new Map<string, { img: HTMLImageElement | null; mb: number }>();
  let generation = 0;
  let disposed = false;
  const make =
    opts.createImage ??
    ((): HTMLImageElement | null => {
      const I = (globalThis as { Image?: typeof Image }).Image;
      return I ? new I() : null;
    });

  const mbOf = (im: PreloadImage): number => (Math.max(1, im.w) * Math.max(1, im.h) * 4) / MB;

  // Liberar = só soltar a referência. Tirar o `src` de um <img> com `decode()` pendente o deixa
  // vivo no Chromium (a promessa nunca termina): medido no ep3, +21 nós por troca de slide.
  const release = (url: string): void => {
    cache.delete(url);
  };

  /** Imagens de um slide; slide estragado (pedaço corrompido) = nenhuma (a pré-carga nunca lança). */
  const imagesOf = (slide: Slide): PreloadImage[] => {
    try {
      return opts.images(slide);
    } catch {
      return [];
    }
  };

  const run = async (gen: number, current: Slide, nextIds: readonly SlideId[]): Promise<void> => {
    const wanted = new Set<string>();
    let total = 0;
    // o atual é residente (já montado): conta e fica guardado
    for (const im of imagesOf(current)) {
      if (wanted.has(im.url)) continue;
      wanted.add(im.url);
      const mb = mbOf(im);
      total += mb;
      if (!cache.has(im.url)) cache.set(im.url, { img: null, mb });
    }
    let full = false;
    for (const id of nextIds) {
      if (full || gen !== generation || disposed || !opts.load) break;
      let slide: Slide;
      try {
        slide = await opts.load(id);
      } catch {
        continue;
      }
      if (gen !== generation || disposed) return;
      for (const im of imagesOf(slide)) {
        if (wanted.has(im.url)) continue;
        const mb = mbOf(im);
        if (total + mb > max) {
          full = true;
          break;
        }
        wanted.add(im.url);
        total += mb;
        if (cache.has(im.url)) continue;
        const img = make();
        if (img) {
          img.decoding = 'async';
          img.src = im.url;
          if (typeof img.decode === 'function') img.decode().catch(() => undefined);
        }
        cache.set(im.url, { img, mb });
      }
    }
    if (gen !== generation || disposed) return;
    for (const url of [...cache.keys()]) if (!wanted.has(url)) release(url);
  };

  return {
    update(current, nextIds) {
      if (disposed) return;
      const gen = ++generation;
      run(gen, current, nextIds).catch(() => undefined);
    },
    get decodedMB() {
      let s = 0;
      for (const e of cache.values()) s += e.mb;
      return s;
    },
    dispose() {
      disposed = true;
      generation++;
      for (const url of [...cache.keys()]) release(url);
    },
  };
}
