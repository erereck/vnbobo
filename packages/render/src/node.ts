/**
 * Montagem de UM objeto e o seu handle (`ObjectHandle`).
 *
 * DOM de um objeto (todas as camadas com `transform-origin` no centro da caixa):
 *
 *   .nv-o      (el) posicionado no referencial do pai (left/top/width/height = x/y/w/h);
 *              transform = translate(animação) rotate(rot + animação) scale(flip × animação)
 *     .nv-c    conteúdo: câmera 3D (`scene3d`) e aparência de desabilitado
 *       .nv-paint   geometria/imagem (SVG ou <img>) + filtros (sombra, brilho, reflexo)
 *       .nv-text    texto (contra-espelhado quando o determinante acumulado é negativo)
 *       img.nv-raster  imagem pronta (`raster` não `stale`) no lugar do vetor
 *       (filhos do grupo dentro de .nv-paint)
 *
 * Visibilidade (normativa, FORMATO §6): mundo `visible:false` OU `visibleWhen` falso
 * escondem e a timeline NÃO mostra; mundo `visible:true` tira o `hidden` base; a timeline
 * (`setVisual.visible`) decide o resto. Usa-se `visibility` (não `display`) para que o texto
 * continue medível (`partBounds`) com o objeto oculto. `visibility: hidden` só é escrito
 * quando oculto (visível = herda), para que um grupo oculto esconda os filhos.
 */
import {
  applyToPoint,
  effectiveOverride,
  effectiveOverrideOf,
  invert,
  isMirrored,
  multiply,
  objectMatrix,
  rotate,
  scale,
  transformedBounds,
  translate,
  type AssetId,
  type Fill,
  type ImageRef,
  type Matrix2D,
  type ObjectId,
  type Paragraph,
  type Rect,
  type SceneObject,
  type ShapeObject,
  type ImageObject,
  type MediaObject,
  type GroupObject,
  type ControlObject,
  type Action,
  type MeterControl,
  type Project,
  type TextBody,
} from '@vnbobo/format';
import type { ResolvedGeometry } from '@vnbobo/geometry';
import { cssFontStack } from '@vnbobo/fonts';
import { html, num, placeBox, px, setCss, svg } from './css.ts';
import {
  applyLinear,
  cssEffectFilters,
  innerShadowFilter,
  invertLinear as invertLinearOrIdentity,
  isPerspectiveShadow,
  mulLinear,
  perspectiveShadowCss,
  reflectionCss,
  scene3dTransform,
  silhouetteFilter,
  softEdgeFilter,
  softEdgeMaskCss,
  type Linear2,
} from './effects.ts';
import { hitShapeOf, isRectGeometry, shapeGeometry, type HitShape } from './geometry.ts';
import { applyFill, applyStroke, compoundStroke, insetRect, svgPaint, type Defs } from './paint.ts';
import {
  alignSplitLayout,
  buildText,
  defaultTextBody,
  hasVisibleText,
  measureUnsplitLetters,
  paragraphsWithText,
  runCss,
  splitTextParts,
  type SplitLetter,
  type TextContext,
  type TextLayout,
  type UnsplitMeasure,
} from './text.ts';
import {
  NEUTRAL_VISUAL,
  type AssetResolver,
  type ObjectHandle,
  type RenderContext,
  type TextParts,
  type VisualState,
} from './index.ts';
import type { RunLinkHit } from './hit.ts';

/**
 * Sobrescrita efetiva do mundo (ObjectId > identidade > nenhuma): a implementação ÚNICA mora no
 * formato (`@vnbobo/format`, `rules.ts`) desde o fim da onda 1 — antes era repetida aqui porque o
 * render não pode depender do runtime. Reexportada para os testes do pacote.
 */
export { effectiveOverride };

/** Contexto compartilhado pela montagem de um slide. */
export interface MountContext {
  doc: Document;
  ctx: RenderContext;
  assets: AssetResolver;
  defs: Defs;
  text: TextContext;
  /** Objetos que são gatilho de sequência interativa (clique conta como interação). */
  triggers: ReadonlySet<ObjectId>;
  /** `<img>` montados (para `ready()`). */
  images: HTMLImageElement[];
  /** Funções de limpeza (listeners) chamadas no `dispose`. */
  cleanups: (() => void)[];
  /** Ordem de desenho (DFS: pai antes dos filhos). */
  nodes: ObjectNode[];
  /** Raiz do slide (`.nv-slide`), referência das medições (`partBounds`). */
  root: HTMLElement;
  /** F5 (P01): escala do texto de fala do jogador (`RenderContext.textScale`; 1 = nada muda). */
  textScale: number;
}

/** Escala mínima (fração da pedida) que o reajuste do texto de fala tenta antes de desistir. */
const SPEECH_FIT_FLOOR = 0.25;
/**
 * Medidas no DOM, no máximo, depois da 1ª (a da escala pedida) — cada uma reconstrói o texto e força um
 * layout (no Android com CPU 4× o reajuste ingênuo, com 9, custava ~100 ms por slide: medido na P01).
 */
const SPEECH_FIT_STEPS = 5;
/** Precisão do reajuste: para quando a faixa [cabe, não cabe] é menor que esta fração da escala pedida. */
const SPEECH_FIT_TOLERANCE = 0.04;
/** Margem da estimativa (a altura não é exatamente ∝ escala²: quebras de linha são degraus). */
const SPEECH_FIT_MARGIN = 0.98;
/** Folga (pt) para "cabe": arredondamento de layout (a mesma do medidor do editor, E09). */
const SPEECH_FIT_SLACK = 0.5;

/** Medida do texto de fala: cabe? e quanto passa (razões > 1 = transborda: altura e largura). */
interface SpeechMeasure {
  fits: boolean;
  /** Altura do conteúdo / altura do retângulo de texto. */
  h: number;
  /** Maior largura de parágrafo (palavra sem quebra) / largura da linha. */
  w: number;
}

/**
 * Próxima escala a tentar depois de uma medida que NÃO coube: a altura de texto que quebra linhas cresce
 * ~ com o quadrado da escala (mais linhas, cada uma mais alta) — `quadratic`; texto de linhas curtas cresce
 * ~ linear (a 2ª tentativa usa a conta linear, mais agressiva). A largura (palavra sem quebra) é linear.
 */
function shrinkGuess(scale: number, m: SpeechMeasure, quadratic: boolean): number {
  const byH = m.h > 1 ? (quadratic ? 1 / Math.sqrt(m.h) : 1 / m.h) : 1;
  const byW = m.w > 1 ? 1 / m.w : 1;
  return scale * Math.min(byH, byW) * SPEECH_FIT_MARGIN;
}

/**
 * Entre uma escala que coube (`lo`, medida `a`) e uma que não coube (`hi`, medida `b`): a escala em que a
 * altura chega ao retângulo, supondo altura ~ escala^k com o `k` das duas medidas (secante em log); a
 * palavra sem quebra (largura) é linear. `null` = sem estimativa confiável (o chamador divide a faixa).
 */
function secantGuess(lo: number, a: SpeechMeasure, hi: number, b: SpeechMeasure): number | null {
  if (b.w > 1) return (hi / b.w) * SPEECH_FIT_MARGIN;
  if (!(a.h > 0 && b.h > a.h && hi > lo)) return null;
  const k = Math.log(b.h / a.h) / Math.log(hi / lo);
  if (!(k > 0.25 && k < 4)) return null;
  return lo * Math.pow(1 / a.h, 1 / k) * SPEECH_FIT_MARGIN;
}

/** As fontes do documento estão todas carregadas (a medida feita agora vale depois do `ready`)? */
function fontsSettled(doc: Document): boolean {
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  return !fonts || fonts.status === 'loaded';
}

/** O corpo com a escala do jogador aplicada por cima da do próprio corpo (`normAutofit`). */
function scaledBody(body: TextBody, scale: number): TextBody {
  const base = body.autofit === 'normal' ? (body.fontScale ?? 1) : 1;
  const out: TextBody = { ...body, autofit: 'normal', fontScale: base * scale };
  if (body.autofit !== 'normal') delete out.lineSpaceReduction;
  return out;
}

/**
 * Os espaços EM PT dos parágrafos (antes/depois e entrelinha exata) acompanham a escala do jogador — o
 * texto todo fica maior ou menor; os em % já acompanham a letra. Sem isso, uma página NVL cheia (30 falas
 * × 12 pt de espaço) não cabe nem com a letra no piso do reajuste.
 */
function scaledParagraphs(paragraphs: readonly Paragraph[], scale: number): Paragraph[] {
  const sp = <T extends Paragraph['spaceBefore']>(s: T): T => (s && 'pt' in s ? ({ pt: s.pt * scale } as T) : s);
  return paragraphs.map((p) => {
    if (!p.spaceBefore && !p.spaceAfter && !(p.lineSpacing && 'pt' in p.lineSpacing)) return p;
    const out: Paragraph = { ...p };
    if (p.spaceBefore) out.spaceBefore = sp(p.spaceBefore);
    if (p.spaceAfter) out.spaceAfter = sp(p.spaceAfter);
    if (p.lineSpacing) out.lineSpacing = sp(p.lineSpacing);
    return out;
  });
}

function linearOf(m: Matrix2D): Linear2 {
  return [m[0], m[1], m[2], m[3]];
}

function invertLinear([a, b, c, d]: Linear2): Linear2 | null {
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [d / det, -b / det, -c / det, a / det];
}

function evalBool(ctx: RenderContext, expr: string | undefined): boolean {
  if (expr === undefined || !ctx.evaluate) return true;
  try {
    return ctx.evaluate(expr);
  } catch (e) {
    console.warn(`[vnbobo/render] expressão inválida "${expr}" (tratada como verdadeira):`, e);
    return true;
  }
}

/** Fill sólido/gradiente/imagem a pintar por baixo (ou nada). */
function hasPaint(fill: Fill | undefined): boolean {
  return !!fill && fill.type !== 'none';
}

// ---------------------------------------------------------------------------
// F6 (L02): valores de expressões (`meter`, `imageExpr`) pelo `RenderContext.interpolate`
// ---------------------------------------------------------------------------
//
// O barril do render só tem `evaluate` (booleano) e `interpolate` (modelo) para o render perguntar ao jogo: o VALOR
// de uma expressão sai do modelo `{expr}` (o texto que o `formatValue` do formato dá — número com 9 casas, texto como
// é). Expressão com `{`/`}` não cabe no modelo (rara: um texto literal com chave) e conta como inválida. Pedido 1 do
// render (CONTRACT): `RenderContext.value?(expr)` no barril — a troca é um lugar (`exprText`).

/** O texto do valor de uma expressão, ou `null` (sem avaliador, expressão que não cabe no modelo, ou que falhou). */
export function exprText(ctx: Pick<RenderContext, 'interpolate'>, expr: string | undefined): string | null {
  if (expr === undefined || !ctx.interpolate || /[{}]/.test(expr)) return null;
  const template = `{${expr}}`;
  let out: string;
  try {
    out = ctx.interpolate(template);
  } catch {
    return null;
  }
  // o `interpolate` do jogo devolve o modelo CRU quando a expressão falha
  return out === template ? null : out;
}

/** Número de uma expressão (`null` = sem valor numérico finito). */
export function exprNumber(ctx: Pick<RenderContext, 'interpolate'>, expr: string | undefined): number | null {
  const s = exprText(ctx, expr);
  if (s === null || s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const ASSET_ID = /^[0-9a-f]{16}$/;

/**
 * "Trocar imagem conforme…" (`ImageObject.imageExpr`, FORMATO §5.9.5): o `AssetId` da expressão, ou `undefined`
 * (`null`/`""`/inválido/asset que o projeto não tem = a imagem base; o jogo registra 1× — o render não tem log).
 */
export function exprAsset(
  ctx: Pick<RenderContext, 'interpolate' | 'project'>,
  expr: string | undefined,
): AssetId | undefined {
  const s = exprText(ctx, expr);
  if (s === null || !ASSET_ID.test(s)) return undefined;
  // o jogo e o editor passam o projeto inteiro (o tipo do barril pede só `stage`/`fonts`)
  const assets = (ctx.project as Partial<Pick<Project, 'assets'>>).assets;
  if (assets && !Object.hasOwn(assets, s)) return undefined;
  return s;
}

/**
 * Fração de uma barra (`control meter`, FORMATO §5.9.5, normativa): `clamp((value − min) / (max − min), 0, 1)` com
 * `min` padrão 0; `max ≤ min` (ou valor que não é número) = 0; `segments` (inteiro ≥ 1) arredonda para BAIXO por
 * segmento. Sem avaliador (`interpolate` ausente — palco do editor sem jogo) = 1: a barra cheia mostra o
 * preenchimento.
 */
export function meterFraction(ctx: Pick<RenderContext, 'interpolate'>, c: MeterControl): number {
  if (!ctx.interpolate) return 1;
  const value = exprNumber(ctx, c.value);
  const max = exprNumber(ctx, c.max);
  const min = c.min === undefined ? 0 : exprNumber(ctx, c.min);
  if (value === null || max === null || min === null || !(max > min)) return 0;
  let f = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const n = c.segments;
  if (n !== undefined && Number.isInteger(n) && n >= 1) f = Math.floor(f * n + 1e-9) / n;
  return f;
}

/** `clip-path` do preenchimento da barra na fração `f`, crescendo para `direction` (o mesmo `inset()` do runtime). */
export function meterClip(f: number, direction: MeterControl['direction']): string {
  const cut = `${num((1 - Math.min(1, Math.max(0, f))) * 100)}%`;
  switch (direction ?? 'right') {
    case 'left':
      return `inset(0 0 0 ${cut})`;
    case 'up':
      return `inset(${cut} 0 0 0)`;
    case 'down':
      return `inset(0 0 ${cut} 0)`;
    default:
      return `inset(0 ${cut} 0 0)`;
  }
}

export class ObjectNode implements ObjectHandle {
  readonly id: ObjectId;
  /** O objeto do formato; só `setSize` o troca (por uma cópia com a caixa nova). */
  object: SceneObject;
  readonly el: HTMLElement;
  readonly parent: ObjectNode | null;
  readonly children: ObjectNode[] = [];
  /** Índice na ordem de desenho (DFS). */
  index = 0;
  /** Maior índice da subárvore (para comparar "acima de"). */
  lastIndex = 0;

  /** Camadas. */
  content!: HTMLElement;
  paint: HTMLElement | null = null;
  textLayout: TextLayout | null = null;
  rasterEl: HTMLImageElement | null = null;
  mediaEl: HTMLMediaElement | null = null;
  imageEl: HTMLImageElement | null = null;
  /** Camada da sombra em perspectiva (por baixo da pintura), se houver. */
  shadowEl: HTMLElement | null = null;
  /** A pintura atual pede a camada de sombra em perspectiva. */
  private wantShadow = false;
  labelEl: HTMLElement | null = null;
  inputEl: HTMLInputElement | null = null;
  /** F6 (L02): partes da barra (`control meter`): o preenchimento recortado e o rótulo. */
  meterFill: HTMLElement | null = null;
  meterLabel: HTMLElement | null = null;
  /** F6 (L02): a imagem de "Trocar imagem conforme…" (`imageExpr`) — vence a do mundo e a base. */
  exprImage: AssetId | undefined;

  /** Estado efetivo (base + mundo). */
  x: number;
  y: number;
  worldVisible: boolean | undefined;
  whenVisible = true;
  whenEnabled = true;
  explicitEnabled = true;
  worldText: string | undefined;
  worldImage: AssetId | undefined;
  rasterStale = false;
  timelineVisible: boolean | null = null;
  visual: VisualState = { ...NEUTRAL_VISUAL };
  /** Visibilidade controlada pela mídia (`hideWhenStopped`). */
  mediaHidden = false;
  /** Chave do que decide a visibilidade das partes deste objeto e dos descendentes. */
  private visKey = '';
  /**
   * `content-visibility: hidden` aplicado (`applySkip`): o CONTEÚDO do objeto oculto não passa
   * por estilo/layout/pintura — o navegador só o calcula quando ele aparece (ou quando alguém
   * mede algo lá dentro: as APIs de layout continuam certas, forçando o cálculo).
   */
  private skipped = false;
  /** `textParts()` foi pedido: as partes podem aparecer com o PRÓPRIO objeto oculto. */
  private partsWanted = false;
  /**
   * F5 (P01): escala do texto de fala APLICADA agora (a pedida, ou a menor que coube — `fitSpeech`);
   * `null` = ainda não reajustada (usa a pedida).
   */
  private speechScale: number | null = null;
  /** F5 (P01): escala de fala com que o texto ATUAL foi construído (`null` = sem escala). */
  private builtSpeechScale: number | null = null;
  /**
   * F5 (P01): o último reajuste mediu com as fontes já carregadas (vale depois do `ready()`); `false` = mediu
   * com alguma fonte carregando (ou não mediu) — o `ready()` refaz.
   */
  private speechFitSettled = false;

  geometry: ResolvedGeometry | null = null;
  private hitCache: HitShape | null = null;
  private parts: TextParts | null = null;
  /** Metadados das letras divididas (para refazer o alinhamento quando as fontes carregam). */
  private splitMeta: SplitLetter[] | null = null;
  private fontWait = false;
  /** Trechos com link do texto atual, por interação. */
  private linkCache: { layout: TextLayout; click: RunLinkHit[]; hover: RunLinkHit[] } | null = null;
  private partCache = new WeakMap<HTMLElement, Rect>();
  private partStates = new Map<HTMLElement, VisualState>();
  private readonly m: MountContext;

  constructor(object: SceneObject, parent: ObjectNode | null, m: MountContext) {
    this.object = object;
    this.id = object.id;
    this.parent = parent;
    this.m = m;
    this.x = object.x;
    this.y = object.y;
    this.el = html(m.doc, 'div', 'nv-o');
    this.el.dataset['nvId'] = object.id;
    this.el.dataset['nvKind'] = object.kind;
    if (object.name) this.el.dataset['nvName'] = object.name;
    if (object.alt) this.el.setAttribute('aria-label', object.alt);
    // F5: pela LINHAGEM (`effectiveOverrideOf`): a cópia desvinculada segue o mundo gravado no ID do original
    const wo = m.ctx.world ? effectiveOverrideOf(m.ctx.world, object) : undefined;
    if (wo) {
      if (wo.x !== undefined) this.x = wo.x;
      if (wo.y !== undefined) this.y = wo.y;
      this.worldVisible = wo.visible;
      this.worldText = wo.text;
      this.worldImage = wo.image;
      if (wo.text !== undefined) this.rasterStale = true;
    }
    this.whenVisible = evalBool(m.ctx, object.visibleWhen);
    this.whenEnabled = evalBool(m.ctx, object.enabledWhen);
    if (object.kind === 'image' && object.imageExpr !== undefined) this.exprImage = exprAsset(m.ctx, object.imageExpr);
  }

  // -------------------------------------------------------------------------
  // Matrizes
  // -------------------------------------------------------------------------

  /** Matriz local BASE (sem animação), com a posição do mundo. */
  baseLocal(): Matrix2D {
    const o = this.object;
    return objectMatrix({ x: this.x, y: this.y, w: o.w, h: o.h, rot: o.rot ?? 0, flipH: !!o.flipH, flipV: !!o.flipV });
  }

  baseWorld(): Matrix2D {
    const local = this.baseLocal();
    return this.parent ? multiply(this.parent.baseWorld(), local) : local;
  }

  /** Translação da animação (pt do PALCO) convertida para o referencial do pai. */
  private parentTranslate(tx: number, ty: number): [number, number] {
    if ((!tx && !ty) || !this.parent) return [tx, ty];
    const inv = invertLinear(linearOf(this.parent.baseWorld()));
    if (!inv) return [tx, ty];
    return [inv[0] * tx + inv[2] * ty, inv[1] * tx + inv[3] * ty];
  }

  /** Matriz local com a pose ANIMADA atual. */
  animLocal(): Matrix2D {
    const o = this.object;
    const v = this.visual;
    const [tx, ty] = this.parentTranslate(v.tx, v.ty);
    let m = translate(this.x + o.w / 2 + tx, this.y + o.h / 2 + ty);
    const r = (o.rot ?? 0) + v.rot;
    if (r) m = multiply(m, rotate(r));
    const fx = (o.flipH ? -1 : 1) * v.sx;
    const fy = (o.flipV ? -1 : 1) * v.sy;
    if (fx !== 1 || fy !== 1) m = multiply(m, scale(fx, fy));
    return multiply(m, translate(-o.w / 2, -o.h / 2));
  }

  animWorld(): Matrix2D {
    const local = this.animLocal();
    return this.parent ? multiply(this.parent.animWorld(), local) : local;
  }

  /** Ponto do palco → referencial local da caixa (pose animada). `null` se a pose é singular. */
  toLocal(x: number, y: number): { x: number; y: number } | null {
    try {
      return applyToPoint(invert(this.animWorld()), { x, y });
    } catch {
      return null;
    }
  }

  baseBounds(): Rect {
    return transformedBounds(this.baseWorld(), this.object.w, this.object.h);
  }

  measuredBounds(): Rect {
    return transformedBounds(this.animWorld(), this.object.w, this.object.h);
  }

  // -------------------------------------------------------------------------
  // Visibilidade, habilitação, estilo do elemento
  // -------------------------------------------------------------------------

  /** Mundo `visible:false` ou `visibleWhen` falso: nada (nem a timeline) mostra. */
  forcedHidden(): boolean {
    return this.worldVisible === false || !this.whenVisible;
  }

  baseVisible(): boolean {
    if (this.forcedHidden()) return false;
    if (this.worldVisible === true) return true;
    return !this.object.hidden;
  }

  /** Visibilidade efetiva do próprio objeto (sem os ancestrais). */
  selfVisible(): boolean {
    if (this.forcedHidden()) return false;
    return this.timelineVisible ?? this.baseVisible();
  }

  /** Visível considerando os ancestrais. */
  visibleInChain(): boolean {
    for (let n: ObjectNode | null = this; n; n = n.parent) if (!n.selfVisible()) return false;
    return true;
  }

  enabled(): boolean {
    return this.explicitEnabled && this.whenEnabled;
  }

  enabledInChain(): boolean {
    for (let n: ObjectNode | null = this; n; n = n.parent) if (!n.enabled()) return false;
    return true;
  }

  /** Opacidade animada acumulada. */
  opacityInChain(): number {
    let o = 1;
    for (let n: ObjectNode | null = this; n; n = n.parent) o *= n.visual.opacity;
    return o;
  }

  applyVisibility(): void {
    const self = this.selfVisible();
    this.el.style.visibility = self ? '' : 'hidden';
    this.applySkip(self);
    // partes com `visibility: visible` reaparecem mesmo com um ancestral `hidden` (CSS): quando
    // muda o que as decide (o próprio objeto ou um ancestral), recalcula as partes da subárvore
    const key = `${self}|${this.forcedHidden()}`;
    if (key !== this.visKey) {
      this.visKey = key;
      this.syncPartVisibility();
    }
  }

  /**
   * Desempenho no celular (1ª montagem): objeto OCULTO ganha `content-visibility: hidden`, e o
   * conteúdo dele (pintura, texto, filhos do grupo) sai do estilo/layout/pintura até aparecer.
   * Medido no Edge com CPU 4× (pausa do ep3, 173 objetos, 149 ocultos na montagem): estilo +
   * layout da 1ª montagem 280–430 → 80–140 ms. O resultado visual é o mesmo: um objeto oculto
   * não mostra nada — EXCETO partes de texto que a timeline mostra com o próprio objeto oculto
   * (typewriter sem fundo): por isso, depois de `textParts()`, o objeto deixa de ser pulado.
   * Partes de DESCENDENTES de um grupo oculto nunca aparecem (`partVisibility`), então o grupo
   * oculto pode ser pulado sempre. As APIs de medição (`partBounds`, `linkAreas`) continuam
   * certas: o navegador força o layout do conteúdo pulado quando alguém mede.
   * Limite (CONTRACT, Critérios 3): ao sair do pulo, o Chromium repinta também os vizinhos. Um
   * vizinho no meio de uma animação (rotação/escala/esmaecer) guarda a pintura daquele estado até
   * outra repintura: serrilhado leve em 3 slides do ep2. As mitigações estão em Pendências.
   * CÓPIAS do DOM (CONTRACT, Regras): o oculto são DUAS propriedades inline (`visibility` e esta).
   * Quem copia um `.nv-o` (`cloneNode`, ex.: `clone()` dos módulos) e mostra a cópia trocando só a
   * `visibility` não vê nada: tire também o `content-visibility` da raiz da cópia.
   */
  private applySkip(self: boolean): void {
    const skip = !self && !this.partsWanted;
    if (skip === this.skipped) return;
    this.skipped = skip;
    if (skip) this.el.style.setProperty('content-visibility', 'hidden');
    else this.el.style.removeProperty('content-visibility');
  }

  /** Algum grupo ancestral oculto (pelo mundo, por `visibleWhen` ou pela timeline). */
  private ancestorHidden(): boolean {
    for (let n = this.parent; n; n = n.parent) if (!n.selfVisible()) return true;
    return false;
  }

  /**
   * Visibilidade CSS de uma parte de texto: `visible` só quando a timeline a mostra e nada a
   * esconde de fora — nem o mundo/`visibleWhen` do objeto, nem um grupo ancestral oculto (senão
   * herda). Uma parte pode aparecer com o PRÓPRIO objeto oculto pela timeline (typewriter sem
   * fundo).
   */
  private partVisibility(s: VisualState): string {
    if (s.visible === false) return 'hidden';
    if (s.visible === true && !this.forcedHidden() && !this.ancestorHidden()) return 'visible';
    return '';
  }

  private syncPartVisibility(): void {
    for (const [part, s] of this.partStates) part.style.visibility = this.partVisibility(s);
    for (const c of this.children) c.syncPartVisibility();
  }

  applyEnabled(): void {
    this.content.classList.toggle('nv-disabled', !this.enabled());
    if (this.enabled()) this.el.removeAttribute('aria-disabled');
    else this.el.setAttribute('aria-disabled', 'true');
    if (this.inputEl && this.m.ctx.mode === 'player') this.inputEl.disabled = !this.enabled();
  }

  private applyTransform(): void {
    const o = this.object;
    const v = this.visual;
    const [tx, ty] = this.parentTranslate(v.tx, v.ty);
    const parts: string[] = [];
    if (tx || ty) parts.push(`translate(${px(tx)}, ${px(ty)})`);
    const r = (o.rot ?? 0) + v.rot;
    if (r) parts.push(`rotate(${num(r)}deg)`);
    const fx = (o.flipH ? -1 : 1) * v.sx;
    const fy = (o.flipV ? -1 : 1) * v.sy;
    if (fx !== 1 || fy !== 1) parts.push(`scale(${num(fx)}, ${num(fy)})`);
    this.el.style.transform = parts.join(' ');
  }

  /** Aplica posição/transformação/opacidade/recorte/visibilidade atuais ao elemento. */
  applyAll(): void {
    placeBox(this.el, this.x, this.y, this.object.w, this.object.h);
    this.applyTransform();
    this.el.style.opacity = this.visual.opacity < 1 ? num(Math.max(0, this.visual.opacity)) : '';
    this.el.style.clipPath = this.visual.clip ?? '';
    this.applyVisibility();
  }

  // -------------------------------------------------------------------------
  // ObjectHandle
  // -------------------------------------------------------------------------

  textParts(): TextParts | null {
    if (this.parts) return this.parts;
    const tl = this.textLayout;
    if (!tl) return null;
    // as partes podem aparecer com o objeto oculto: o conteúdo deixa de ser pulado (`applySkip`)
    if (!this.partsWanted) {
      this.partsWanted = true;
      this.applySkip(this.selfVisible());
    }
    // layout exato do texto inteiro, medido antes de dividir (null sem layout: happy-dom)
    const unsplit = this.m.root.isConnected ? this.withFlatPose(() => measureUnsplitLetters(tl)) : null;
    const split = splitTextParts(tl, this.m.doc);
    this.parts = { letters: split.letters, words: split.words, paragraphs: split.paragraphs, background: this.paint };
    this.splitMeta = split.meta;
    this.alignParts(unsplit);
    return this.parts;
  }

  /**
   * Reproduz nas partes o layout do texto sem divisão (`alignSplitLayout`: mesmas quebras de
   * linha e posições das letras). Sem layout (happy-dom) não faz nada. Com fontes ainda
   * carregando, alinha agora e de novo quando elas terminarem.
   */
  private alignParts(unsplit: UnsplitMeasure | null = null): void {
    const tl = this.textLayout;
    const meta = this.splitMeta;
    if (!tl || !meta || !this.m.root.isConnected) return;
    this.withFlatPose(() => alignSplitLayout(tl, meta, unsplit));
    this.partCache = new WeakMap();
    const fonts = (this.m.doc as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts && fonts.status === 'loading' && !this.fontWait && fonts.ready) {
      this.fontWait = true;
      void fonts.ready.then(() => {
        this.fontWait = false;
        if (this.textLayout === tl && this.splitMeta === meta) this.alignParts();
      });
    }
  }

  /**
   * Executa `fn` (medições) com o objeto, os grupos ancestrais, a câmera, o bloco de texto e as
   * partes animadas SEM transformação (referencial do layout); restaura tudo depois.
   */
  private withFlatPose<T>(fn: () => T): T {
    const saved: [HTMLElement, string][] = [];
    const flat = (el: HTMLElement | null | undefined): void => {
      if (!el) return;
      saved.push([el, el.style.transform]);
      el.style.transform = 'none';
    };
    for (const part of this.partStates.keys()) flat(part);
    flat(this.textLayout?.el);
    for (let n: ObjectNode | null = this; n; n = n.parent) {
      flat(n.content);
      flat(n.el);
    }
    try {
      return fn();
    } finally {
      for (const [el, t] of saved.reverse()) el.style.transform = t;
    }
  }

  setVisual(state: VisualState, part?: HTMLElement): void {
    if (part && part !== this.el) {
      this.partStates.set(part, { ...state });
      this.applyPart(part, state);
      return;
    }
    this.visual = { ...state };
    this.timelineVisible = state.visible;
    this.applyTransform();
    this.el.style.opacity = state.opacity < 1 ? num(Math.max(0, state.opacity)) : '';
    this.el.style.clipPath = state.clip ?? '';
    this.applyVisibility();
  }

  /**
   * Estado de animação de uma parte (letra/palavra/parágrafo/fundo) no referencial dela. A
   * translação vem em pt do PALCO: para as partes do texto, o referencial é o do bloco de texto
   * (objeto e grupos × `tl.linear` = rotação do corpo, `vert270`, contra-espelho).
   */
  private applyPart(part: HTMLElement, s: VisualState): void {
    const isBg = part === this.paint;
    const base = linearOf(this.baseWorld());
    const world = !isBg && this.textLayout ? mulLinear(base, this.textLayout.linear) : base;
    let [tx, ty] = [s.tx, s.ty];
    if (tx || ty) {
      const inv = invertLinear(world);
      if (inv) [tx, ty] = [inv[0] * s.tx + inv[2] * s.ty, inv[1] * s.tx + inv[3] * s.ty];
    }
    const t: string[] = [];
    if (tx || ty) t.push(`translate(${px(tx)}, ${px(ty)})`);
    if (s.rot) t.push(`rotate(${num(s.rot)}deg)`);
    if (s.sx !== 1 || s.sy !== 1) t.push(`scale(${num(s.sx)}, ${num(s.sy)})`);
    part.style.transform = t.join(' ');
    part.style.opacity = s.opacity < 1 ? num(Math.max(0, s.opacity)) : '';
    part.style.clipPath = s.clip ?? '';
    part.style.visibility = this.partVisibility(s);
  }

  resetVisual(): void {
    this.visual = { ...NEUTRAL_VISUAL };
    this.timelineVisible = null;
    for (const part of this.partStates.keys()) {
      part.style.transform = '';
      part.style.opacity = '';
      part.style.clipPath = '';
      part.style.visibility = '';
    }
    this.partStates.clear();
    this.applyTransform();
    this.el.style.opacity = '';
    this.el.style.clipPath = '';
    this.applyVisibility();
  }

  partBounds(part: HTMLElement): Rect {
    const cached = this.partCache.get(part);
    if (cached) return cached;
    // raiz guardada (sem `closest`: nada de consultas por seletor a cada medição)
    const root = this.m.root.isConnected && this.m.root.contains(this.el) ? this.m.root : null;
    const fallback = (): Rect => {
      if (part === this.paint) return this.baseBounds();
      const tl = this.textLayout;
      if (!tl) return this.baseBounds();
      return transformedBounds(multiply(this.baseWorld(), translate(tl.rect.x, tl.rect.y)), tl.rect.w, tl.rect.h);
    };
    if (!root) return fallback();
    // mede SEM animação: troca temporariamente as transformações animadas pela pose base — a da
    // parte e das partes que a contêm (letra › palavra › parágrafo), a do objeto e a dos grupos
    // ancestrais — e devolve tudo depois
    const saved: [HTMLElement, string][] = [];
    const swap = (el: HTMLElement, css: string): void => {
      saved.push([el, el.style.transform]);
      el.style.transform = css;
    };
    for (let e: HTMLElement | null = part; e && e !== this.el; e = e.parentElement)
      if (e === part || this.partStates.has(e)) swap(e, '');
    for (let n: ObjectNode | null = this; n; n = n.parent) swap(n.el, n.baseTransformCss());
    const rr = root.getBoundingClientRect();
    const pr = part.getBoundingClientRect();
    for (const [el, css] of saved.reverse()) el.style.transform = css;
    const stageW = root.offsetWidth || Number.parseFloat(root.style.width) || 0;
    const k = rr.width > 0 && stageW > 0 ? stageW / rr.width : 0;
    if (!k || (pr.width === 0 && pr.height === 0)) return fallback();
    const r = { x: (pr.left - rr.left) * k, y: (pr.top - rr.top) * k, w: pr.width * k, h: pr.height * k };
    this.partCache.set(part, r);
    return r;
  }

  baseTransformCss(): string {
    const o = this.object;
    const parts: string[] = [];
    if (o.rot) parts.push(`rotate(${num(o.rot)}deg)`);
    if (o.flipH || o.flipV) parts.push(`scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`);
    return parts.join(' ');
  }

  setVisible(visible: boolean): void {
    this.worldVisible = visible;
    this.applyVisibility();
  }

  setText(text: string): void {
    this.worldText = text;
    this.rasterStale = true;
    this.rebuildText();
    // F5 (P01): o texto novo de uma caixa de fala com a escala do jogador é reajustado de novo
    if (this.speechTarget() !== null) this.fitSpeech();
    this.applyRaster();
  }

  /** As partes de texto já foram pedidas (o runtime guarda referências a elas). */
  get partsRequested(): boolean {
    return this.parts !== null;
  }

  setImage(asset: AssetId): void {
    this.worldImage = asset;
    this.rebuildPaint();
  }

  setPosition(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.partCache = new WeakMap();
    placeBox(this.el, this.x, this.y, this.object.w, this.object.h);
  }

  /**
   * PE23 (pedido do runtime, `ChoiceRefit`): nova caixa (pt) do objeto montado — refaz a caixa, a geometria, a pintura
   * e o texto (a imagem pronta do PowerPoint, feita para a caixa antiga, deixa de valer). Grupo: nada (os filhos não
   * acompanhariam). Medida inválida ou igual: nada.
   */
  setSize(w: number, h: number): void {
    const o = this.object;
    if (o.kind === 'group' || !(w > 0) || !(h > 0) || (Math.abs(o.w - w) < 1e-6 && Math.abs(o.h - h) < 1e-6)) return;
    this.object = { ...o, w, h } as SceneObject;
    this.geometry = null;
    this.hitCache = null;
    this.partCache = new WeakMap();
    this.rasterStale = true;
    placeBox(this.el, this.x, this.y, w, h);
    this.rebuildPaint();
    if (this.object.kind === 'shape') {
      this.rebuildText();
      if (this.speechTarget() !== null) this.fitSpeech();
    }
    this.applyRaster();
  }

  setEnabled(enabled: boolean): void {
    this.explicitEnabled = enabled;
    this.applyEnabled();
  }

  media(): HTMLMediaElement | null {
    return this.mediaEl;
  }

  // -------------------------------------------------------------------------
  // Teste de toque
  // -------------------------------------------------------------------------

  /** Caixa da imagem pronta (raster) ativa, ou null. */
  activeRasterBox(): Rect | null {
    const o = this.object;
    if ((o.kind !== 'shape' && o.kind !== 'group') || !o.raster || o.raster.stale || this.rasterStale) return null;
    return o.raster.box ?? { x: 0, y: 0, w: o.w, h: o.h };
  }

  hitShape(): HitShape {
    if (!this.hitCache)
      this.hitCache = hitShapeOf(this.geometry?.paths ?? shapeGeometry(undefined, this.object.w, this.object.h).paths);
    return this.hitCache;
  }

  /** Texto visível (para formas sem preenchimento: contorno + texto). */
  textRect(): Rect | null {
    const tl = this.textLayout;
    if (!tl || !hasVisibleText(tl.source)) return null;
    return tl.rect;
  }

  /** Trechos com link (`Run.link`, FORMATO §6.2) da interação pedida, no texto efetivo atual. */
  linkRuns(kind: 'click' | 'hover'): readonly RunLinkHit[] {
    const tl = this.textLayout;
    if (!tl) return [];
    if (this.linkCache?.layout !== tl) {
      const click: RunLinkHit[] = [];
      const hover: RunLinkHit[] = [];
      tl.source.forEach((p, paragraph) =>
        p.runs.forEach((r, run) => {
          if (!/\S/u.test(r.text)) return;
          const c: Action[] | undefined = r.link?.click;
          const h: Action[] | undefined = r.link?.hover;
          if (c && c.length > 0) click.push({ paragraph, run, actions: c });
          if (h && h.length > 0) hover.push({ paragraph, run, actions: h });
        }),
      );
      this.linkCache = { layout: tl, click, hover };
    }
    return this.linkCache[kind];
  }

  /**
   * Áreas dos trechos `links` no referencial do BLOCO de texto sem transformação (pt; origem no
   * canto do retângulo de texto): os retângulos de linha de cada `.nv-r` do trecho, medidos no
   * navegador (`getClientRects`) com o pose zerado. `null` = sem layout (happy-dom/Node): o
   * chamador usa o retângulo do texto inteiro.
   */
  linkAreas(links: readonly RunLinkHit[]): Rect[][] | null {
    const tl = this.textLayout;
    if (!tl || links.length === 0 || !this.m.root.isConnected) return null;
    return this.withFlatPose(() => {
      const tr = tl.el.getBoundingClientRect();
      if (!(tr.width > 0) || !(tl.rect.w > 0)) return null;
      const k = tl.rect.w / tr.width;
      const index = new Map<string, number>();
      links.forEach((l, i) => index.set(`${l.paragraph}:${l.run}`, i));
      const out: Rect[][] = links.map(() => []);
      const visit = (el: Element, pi: number): void => {
        for (const c of Array.from(el.children)) {
          const he = c as HTMLElement;
          if (he.classList.contains('nv-r')) {
            const i = index.get(`${pi}:${he.dataset['r'] ?? ''}`);
            if (i === undefined) continue;
            for (const r of Array.from(he.getClientRects())) {
              if (r.width <= 0 && r.height <= 0) continue;
              (out[i] as Rect[]).push({
                x: (r.left - tr.left) * k,
                y: (r.top - tr.top) * k,
                w: r.width * k,
                h: r.height * k,
              });
            }
          } else if (!he.classList.contains('nv-ch') && !he.classList.contains('nv-bu')) visit(he, pi);
        }
      };
      tl.paragraphs.forEach((pe, pi) => visit(pe, pi));
      return out;
    });
  }

  /** Ponto do referencial da caixa → referencial do bloco de texto sem transformação. */
  boxToText(x: number, y: number): { x: number; y: number } | null {
    const tl = this.textLayout;
    if (!tl) return null;
    const r = tl.rect;
    const [vx, vy] = applyLinear(invertLinearOrIdentity(tl.linear), x - (r.x + r.w / 2), y - (r.y + r.h / 2));
    return { x: vx + r.w / 2, y: vy + r.h / 2 };
  }

  /** Retângulo do bloco de texto → caixa no PALCO (pose animada; envoltória dos 4 cantos). */
  textRectToStage(a: Rect): Rect | null {
    const tl = this.textLayout;
    if (!tl) return null;
    const r = tl.rect;
    const world = this.animWorld();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [cx, cy] of [
      [a.x, a.y],
      [a.x + a.w, a.y],
      [a.x, a.y + a.h],
      [a.x + a.w, a.y + a.h],
    ] as const) {
      const [vx, vy] = applyLinear(tl.linear, cx - r.w / 2, cy - r.h / 2);
      const p = applyToPoint(world, { x: vx + r.x + r.w / 2, y: vy + r.y + r.h / 2 });
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // -------------------------------------------------------------------------
  // Montagem (por tipo)
  // -------------------------------------------------------------------------

  /** Parágrafos efetivos (texto do mundo aplicado). */
  effectiveText(): { body: TextBody; paragraphs: Paragraph[] } | null {
    const o = this.object;
    if (o.kind !== 'shape') return null;
    if (this.worldText !== undefined) {
      const body = o.text ?? defaultTextBody();
      return { body, paragraphs: paragraphsWithText(body, this.worldText) };
    }
    if (!o.text) return null;
    return { body: o.text, paragraphs: o.text.paragraphs };
  }

  rebuildText(): void {
    const o = this.object;
    if (o.kind !== 'shape') {
      if (o.kind === 'control' && this.worldText !== undefined) {
        if (this.labelEl) this.labelEl.textContent = this.worldText;
        if (this.inputEl) this.inputEl.value = this.worldText;
      }
      return;
    }
    const eff = this.effectiveText();
    const old = this.textLayout?.el ?? null;
    this.parts = null;
    this.splitMeta = null;
    this.partStates.clear();
    this.partCache = new WeakMap();
    // partes antigas descartadas: oculto volta a ser pulado até o próximo `textParts()`
    if (this.partsWanted) {
      this.partsWanted = false;
      this.applySkip(this.selfVisible());
    }
    if (!eff) {
      old?.remove();
      this.textLayout = null;
      return;
    }
    const tr = this.geometry?.textRect ?? { x: 0, y: 0, w: o.w, h: o.h };
    // F5 (P01): texto de FALA com a escala do jogador (a reajustada por `fitSpeech`, ou a pedida)
    const target = this.speechTarget();
    const scale = target === null ? null : (this.speechScale ?? target);
    this.builtSpeechScale = scale;
    const body = scale === null ? eff.body : scaledBody(eff.body, scale);
    const paragraphs = scale === null ? eff.paragraphs : scaledParagraphs(eff.paragraphs, scale);
    const layout = buildText(body, paragraphs, tr, this.m.text, {
      counterMirror: isMirrored(this.baseWorld()),
      scene3d: eff.body.scene3d ? scene3dTransform(eff.body.scene3d, this.m.ctx.project.stage.h) : null,
    });
    const noFillNoLine = !hasPaint(o.fill) && !o.line;
    if (noFillNoLine) {
      // efeitos da forma sem pintura vão para o texto, DEPOIS dos efeitos dos próprios trechos
      const f = cssEffectFilters(o.effects, linearOf(this.baseWorld()));
      if (f.length) layout.el.style.filter = [...layout.filters, ...f].join(' ');
    }
    if (old) old.replaceWith(layout.el);
    else if (this.rasterEl) this.content.insertBefore(layout.el, this.rasterEl);
    else this.content.appendChild(layout.el);
    this.textLayout = layout;
  }

  /**
   * F5 (P01): escala pedida para o texto de FALA deste objeto — forma com `text.role` `dialogue` ou
   * `speaker` e texto horizontal, com `RenderContext.textScale ≠ 1` —, ou `null` (nada muda). Depois da F8
   * (PE32): também o texto de CENA com `text.readingScale` (documento, cartaz, quadro) — a mesma escala do
   * jogador e o mesmo reajuste sem transbordo (`fitSpeech`); sem o campo, como antes.
   */
  speechTarget(): number | null {
    const s = this.m.textScale;
    if (s === 1) return null;
    const o = this.object;
    if (o.kind !== 'shape' || !o.text) return null;
    if (o.text.role !== 'dialogue' && o.text.role !== 'speaker' && o.text.readingScale !== true) return null;
    if (o.text.vert && o.text.vert !== 'horz') return null;
    return s;
  }

  /**
   * F5 (P01): o último reajuste do texto de fala mediu com alguma fonte ainda carregando (ou não mediu):
   * o `ready()` do slide refaz. Com as fontes já carregadas na montagem (o caso de todo slide depois do
   * 1º), a medida vale e o `ready()` não paga outro reajuste.
   */
  get speechFitStale(): boolean {
    return !this.speechFitSettled;
  }

  /**
   * F5 (P01): REAJUSTA a escala do texto de fala para caber no retângulo de texto (como o "Reduzir o
   * texto" do editor, E09 — mas no player, com a escala do jogador): tenta a pedida; se transborda,
   * ESTIMA a escala que cabe pela razão medida (altura ~ escala², palavra sem quebra ~ escala) e refina
   * entre a maior que coube e a menor que não coube até `SPEECH_FIT_TOLERANCE` da pedida — no máximo
   * `SPEECH_FIT_STEPS` medidas além da 1ª, cada uma no DOM com a pose zerada (o que já transbordava em 1
   * também encolhe: nunca transborda, até o piso `SPEECH_FIT_FLOOR`). Com a pedida > 1 e o texto cabendo
   * em 1, o piso é 1: o "maior" nunca deixa a fala menor que a original (W9). Sem layout (happy-dom, raiz
   * fora do documento) fica a pedida. Devolve se o texto foi reconstruído (as partes antigas não valem mais).
   */
  fitSpeech(): boolean {
    const target = this.speechTarget();
    if (target === null) {
      this.speechFitSettled = true;
      if (this.speechScale === null && this.builtSpeechScale === null) return false;
      this.speechScale = null;
      this.rebuildText();
      this.applyRaster();
      return true;
    }
    // a imagem pronta mostra o texto no tamanho de antes: o vetor volta a ser desenhado
    if (this.rasterEl && !this.rasterStale) {
      this.rasterStale = true;
      this.applyRaster();
    }
    let rebuilt = false;
    /** Constrói o texto na escala `s` (só se o atual for de outra) e mede; `null` sem layout. */
    const measure = (s: number): SpeechMeasure | null => {
      this.speechScale = s;
      if (this.builtSpeechScale !== s) {
        this.rebuildText();
        rebuilt = true;
      }
      const tl = this.textLayout;
      return tl ? this.textMeasure(tl) : null;
    };
    const done = (): boolean => {
      this.speechFitSettled = fontsSettled(this.m.doc);
      return rebuilt;
    };
    const first = measure(target);
    if (!first) {
      this.speechFitSettled = false;
      return rebuilt;
    }
    if (first.fits) return done();
    let floor = target * SPEECH_FIT_FLOOR;
    const tolerance = SPEECH_FIT_TOLERANCE * target;
    /** Maior escala que coube (`null` = nenhuma ainda) e menor que não coube, com as medidas. */
    let lo: number | null = null;
    let loM: SpeechMeasure | null = null;
    // PISO (W9, pedido 2 da P02): com a escala pedida MAIOR que 1, a fala nunca fica menor que no tamanho de
    // sempre quando cabia nele — a busca por degraus de quebra de linha podia parar abaixo de 1 (Salve: 57 de 57
    // caixas a 0,89–0,99×). Uma medida a mais, só aqui; se nem em 1 cabe (já transbordava), o piso de antes.
    if (target > 1) {
      const at1 = measure(1);
      if (at1?.fits) {
        floor = 1;
        lo = 1;
        loM = at1;
      }
    }
    let hi = target;
    let hiM = first;
    let next = shrinkGuess(target, first, true);
    for (let i = 0; i < SPEECH_FIT_STEPS; i++) {
      const low = lo ?? floor;
      // a estimativa fica dentro da faixa; sem estimativa útil, o meio dela
      let s = Math.min(Math.max(next, low), hi);
      if (s >= hi || (lo !== null && s <= lo)) s = (low + hi) / 2;
      const m = measure(s);
      if (!m) break;
      if (m.fits) {
        lo = s;
        loM = m;
      } else {
        hi = s;
        hiM = m;
        if (hi <= floor) break; // nem o piso cabe
      }
      if (lo === null) {
        next = shrinkGuess(s, m, false);
        continue;
      }
      if (hi - lo <= tolerance) break;
      const g = loM ? secantGuess(lo, loM, hi, hiM) : null;
      // a estimativa diz que a maior que cabe está colada na que já coube: para aqui
      if (g !== null && g - lo <= tolerance / 2) break;
      next = g ?? (lo + hi) / 2;
    }
    // termina na maior que coube; sem nenhuma, no piso (nem o piso cabendo, fica o piso)
    const final = lo ?? floor;
    this.speechScale = final;
    if (this.builtSpeechScale !== final) {
      this.rebuildText();
      rebuilt = true;
    }
    return done();
  }

  /**
   * O texto cabe no retângulo de texto (sem as margens)? Altura do conteúdo (1º parágrafo ao último,
   * com as margens deles) e largura de cada parágrafo (palavra maior que a linha, sem quebra), medidas
   * com a pose zerada, e quanto passa (razões); `null` sem layout.
   */
  private textMeasure(tl: TextLayout): SpeechMeasure | null {
    const root = this.m.root;
    if (!root.isConnected) return null;
    const ps = tl.paragraphs;
    if (!ps.length) return { fits: true, h: 0, w: 0 };
    return this.withFlatPose(() => {
      const rr = root.getBoundingClientRect();
      const stageW = root.offsetWidth || Number.parseFloat(root.style.width) || 0;
      const k = rr.width > 0 && stageW > 0 ? stageW / rr.width : 0;
      if (!k) return null;
      const first = ps[0] as HTMLElement;
      const last = ps[ps.length - 1] as HTMLElement;
      const a = first.getBoundingClientRect();
      const b = last.getBoundingClientRect();
      if (a.height === 0 && b.height === 0 && a.width === 0) return null;
      const view = this.m.doc.defaultView;
      const margin = (e: HTMLElement, side: 'marginTop' | 'marginBottom'): number =>
        Number.parseFloat(view?.getComputedStyle(e)[side] ?? '0') || 0;
      const height = (b.bottom - a.top) * k + margin(first, 'marginTop') + margin(last, 'marginBottom');
      const boxH = tl.rect.h;
      let fits = height <= boxH + SPEECH_FIT_SLACK;
      let w = 0;
      for (const p of ps) {
        if (p.scrollWidth - p.clientWidth > SPEECH_FIT_SLACK) fits = false;
        if (p.clientWidth > 0) w = Math.max(w, p.scrollWidth / p.clientWidth);
      }
      const h = boxH > 0 ? height / boxH : height > SPEECH_FIT_SLACK ? Number.POSITIVE_INFINITY : 0;
      return { fits, h, w };
    });
  }

  /** Mostra o raster (não `stale`) ou o vetor. */
  applyRaster(): void {
    if (!this.rasterEl) return;
    const active = this.activeRasterBox() !== null;
    this.rasterEl.style.display = active ? '' : 'none';
    if (this.paint) this.paint.style.visibility = active ? 'hidden' : '';
    if (this.shadowEl) this.shadowEl.style.visibility = active ? 'hidden' : '';
    if (this.textLayout) this.textLayout.el.style.opacity = active ? '0' : '';
  }

  rebuildPaint(): void {
    const o = this.object;
    const old = this.paint;
    let fresh: HTMLElement | null = null;
    if (o.kind === 'shape') fresh = this.buildShapePaint(o, this.worldImage);
    else if (o.kind === 'image') fresh = this.buildImagePaint(o, this.imageRef(o.image));
    else if (o.kind === 'media') fresh = this.buildImagePaint(o, o.poster ? this.imageRef(o.poster) : null);
    if (!fresh) return;
    if (old) old.replaceWith(fresh);
    else this.content.insertBefore(fresh, this.content.firstChild);
    this.paint = fresh;
    this.hitCache = null;
    this.syncShadow();
    // a mídia escondida (`hideWhenStopped`) continua escondida com a pintura nova (W19)
    if (this.mediaHidden) {
      fresh.style.visibility = 'hidden';
      if (this.shadowEl) this.shadowEl.style.visibility = 'hidden';
    }
    this.applyRaster();
  }

  private imageRef(ref: ImageRef): ImageRef {
    // F6: precedência normativa (FORMATO §5.9.5) — `imageExpr` válida > imagem do MUNDO (`setImage`) > base
    const swap = this.exprImage ?? this.worldImage;
    if (swap === undefined || swap === ref.asset) return ref;
    // imagem trocada pelo mundo: recorte/operações eram da imagem antiga
    return ref.alpha !== undefined ? { asset: swap, alpha: ref.alpha } : { asset: swap };
  }

  private worldRotation(): number {
    const m = this.baseWorld();
    return (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  }

  buildShapePaint(o: ShapeObject, swapImage: AssetId | undefined): HTMLElement {
    const doc = this.m.doc;
    const defs = this.m.defs;
    const w = o.w;
    const h = o.h;
    const geom = (this.geometry ??= shapeGeometry(o.geometry, w, h));
    const paint = html(doc, 'div', 'nv-paint');
    const root = svg(doc, 'svg', { class: 'nv-svg', width: Math.max(w, 1), height: Math.max(h, 1) });
    root.setAttribute('aria-hidden', 'true');
    paint.appendChild(root);
    let g: SVGElement = root;
    const fx = o.effects;
    if (fx?.innerShadow) {
      const inner = svg(doc, 'g', { filter: `url(#${innerShadowFilter(defs, fx.innerShadow, { w, h })})` });
      g.appendChild(inner);
      g = inner;
    }
    if (fx?.softEdge && fx.softEdge.radius > 0) {
      const soft = svg(doc, 'g', { filter: `url(#${softEdgeFilter(defs, fx.softEdge.radius)})` });
      g.appendChild(soft);
      g = soft;
    }
    let fill: Fill = o.fill;
    if (swapImage !== undefined) {
      fill =
        fill.type === 'image'
          ? { ...fill, image: this.imageRef(fill.image) }
          : { type: 'image', image: { asset: swapImage }, mode: 'stretch' };
    }
    const box: Rect = { x: 0, y: 0, w, h };
    const p = svgPaint(fill, box, defs, this.worldRotation());
    let clipId: string | undefined;
    if (o.line?.align === 'in') {
      clipId = defs.id('c');
      const cp = svg(doc, 'clipPath', { id: clipId });
      for (const gp of geom.paths)
        if (gp.fill !== 'none') cp.appendChild(svg(doc, 'path', { d: gp.d, 'clip-rule': 'evenodd' }));
      defs.el.appendChild(cp);
    }
    for (const gp of geom.paths) {
      const pe = svg(doc, 'path', { d: gp.d, 'fill-rule': 'evenodd' });
      if (gp.fill !== 'none' && fill.type !== 'none') applyFill(pe, p);
      else pe.setAttribute('fill', 'none');
      // contorno composto só em caminho fechado (lados dentro/fora); centrado nas formas [A VERIFICAR:
      // os únicos casos reais são de imagem]
      const compound =
        o.line && gp.stroke && gp.fill !== 'none'
          ? compoundStroke(gp.d, o.line, box, defs, o.line.align === 'in' ? 'in' : 'ctr')
          : null;
      if (o.line && gp.stroke && !compound) applyStroke(pe, o.line, box, defs, clipId ? { clipId } : {});
      g.appendChild(pe);
      if (fill.type !== 'none' && gp.fill !== 'none' && gp.fill !== 'norm') {
        const dark = gp.fill.startsWith('darken');
        const amount = gp.fill.endsWith('Less') ? 0.2 : 0.4;
        g.insertBefore(
          svg(doc, 'path', {
            d: gp.d,
            'fill-rule': 'evenodd',
            fill: dark ? '#000000' : '#FFFFFF',
            'fill-opacity': amount,
          }),
          pe.nextSibling,
        );
      }
      if (compound) g.appendChild(compound);
    }
    const painted = hasPaint(fill) || !!o.line;
    this.wantShadow = this.ownsPerspectiveShadow(painted);
    this.applyPaintEffects(paint, o.effects, painted, this.wantShadow);
    return paint;
  }

  /**
   * Sombra/brilho/reflexo na camada de pintura (formas sem preenchimento nem contorno: no texto).
   * `ownShadow`: a sombra em perspectiva vai para uma camada própria (`buildShadow`).
   */
  private applyPaintEffects(paint: HTMLElement, fx: ShapeObject['effects'], painted: boolean, ownShadow = false): void {
    if (!fx) return;
    if (painted) {
      const filters = cssEffectFilters(fx, linearOf(this.baseWorld()), ownShadow);
      if (filters.length) paint.style.filter = filters.join(' ');
    }
    if (fx.reflection) setCss(paint, { '-webkit-box-reflect': reflectionCss(fx.reflection) });
  }

  /**
   * Camada da sombra em PERSPECTIVA (`effects.ts`, `perspectiveShadowCss`): cópia da pintura
   * transformada em silhueta colorida, por baixo dela. Refeita junto com a pintura.
   */
  syncShadow(): void {
    this.shadowEl?.remove();
    this.shadowEl = null;
    if (this.wantShadow && this.paint) this.buildShadow(this.paint);
  }

  private buildShadow(paint: HTMLElement): void {
    const o = this.object;
    const s = 'effects' in o ? o.effects?.outerShadow : undefined;
    if (!s || !isPerspectiveShadow(s)) return;
    const layer = html(this.m.doc, 'div', 'nv-shadow');
    layer.setAttribute('aria-hidden', 'true');
    const copy = paint.cloneNode(true) as HTMLElement;
    copy.className = 'nv-shadow-copy';
    copy.style.filter = '';
    copy.style.removeProperty('-webkit-box-reflect');
    copy.style.visibility = '';
    removeMedia(copy);
    // a transformação fica DENTRO do filtro: o desfoque vale no referencial já achatado (como no
    // PowerPoint, em que `blurRad` é medido na sombra pronta)
    const inner = html(this.m.doc, 'div', 'nv-shadow-copy');
    const t = perspectiveShadowCss(s, linearOf(this.baseWorld()), o.w, o.h);
    inner.style.transformOrigin = t.origin;
    inner.style.transform = t.transform;
    inner.appendChild(copy);
    layer.appendChild(inner);
    layer.style.filter = `url(#${silhouetteFilter(this.m.defs, s.color, Math.max(0, s.blur))})`;
    this.content.insertBefore(layer, paint);
    this.shadowEl = layer;
  }

  /** O objeto desenha a própria sombra em perspectiva (imagens/mídia e formas pintadas). */
  private ownsPerspectiveShadow(painted: boolean): boolean {
    const o = this.object;
    if (o.kind !== 'image' && o.kind !== 'media' && o.kind !== 'shape') return false;
    const s = o.effects?.outerShadow;
    return painted && !!s && isPerspectiveShadow(s);
  }

  buildImagePaint(o: ImageObject | MediaObject, ref: ImageRef | null): HTMLElement {
    const doc = this.m.doc;
    const defs = this.m.defs;
    const w = o.w;
    const h = o.h;
    const geom = (this.geometry ??= shapeGeometry(o.geometry, w, h));
    const rectMask = isRectGeometry(o.geometry);
    let videoBox: HTMLElement | null = null;
    const paint = html(doc, 'div', 'nv-paint');
    const box: Rect = { x: 0, y: 0, w, h };
    if (hasPaint(o.fill)) {
      const under = svg(doc, 'svg', { class: 'nv-svg', width: Math.max(w, 1), height: Math.max(h, 1) });
      under.setAttribute('aria-hidden', 'true');
      const p = svgPaint(o.fill, box, defs, this.worldRotation());
      for (const gp of geom.paths) {
        if (gp.fill === 'none') continue;
        const pe = svg(doc, 'path', { d: gp.d, 'fill-rule': 'evenodd' });
        applyFill(pe, p);
        under.appendChild(pe);
      }
      paint.appendChild(under);
    }
    if (ref) {
      const imgbox = html(doc, 'div', 'nv-imgbox');
      if (!rectMask) {
        const filled = geom.paths.filter((gp) => gp.fill !== 'none');
        if (filled.length === 1) imgbox.style.clipPath = `path(evenodd, '${(filled[0] as { d: string }).d}')`;
        else if (filled.length > 1) {
          // vários caminhos: UNIÃO (cada um par-ímpar), como a pintura das formas e o teste de toque
          const id = defs.id('m');
          const cp = svg(doc, 'clipPath', { id });
          for (const gp of filled) cp.appendChild(svg(doc, 'path', { d: gp.d, 'clip-rule': 'evenodd' }));
          defs.el.appendChild(cp);
          imgbox.style.clipPath = `url(#${id})`;
        }
      }
      const area = insetRect(box, o.stretchInsets);
      const holder = html(doc, 'div', 'nv-area');
      placeBox(holder, area.x, area.y, area.w, area.h);
      const img = html(doc, 'img');
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      const url = this.m.assets.imageUrl(ref, { w: area.w, h: area.h });
      img.src = url;
      const c = ref.crop ?? { l: 0, t: 0, r: 0, b: 0 };
      const fw = 1 - c.l - c.r;
      const fh = 1 - c.t - c.b;
      const iw = fw > 0 ? 1 / fw : 1;
      const ih = fh > 0 ? 1 / fh : 1;
      img.style.left = `${num(-c.l * iw * 100)}%`;
      img.style.top = `${num(-c.t * ih * 100)}%`;
      img.style.width = `${num(iw * 100)}%`;
      img.style.height = `${num(ih * 100)}%`;
      if (ref.alpha !== undefined && ref.alpha < 1) img.style.opacity = num(Math.max(0, ref.alpha));
      holder.appendChild(img);
      imgbox.appendChild(holder);
      const fx = o.effects;
      // sombra interna: por cima da foto, por baixo do contorno (ep1 s697: a borda da foto
      // escurece). Filtro pelo ALFA, numa camada POR FORA do recorte/máscara: segue a borda da
      // máscara e a silhueta de um PNG recortado (ep2 s330 — um `box-shadow: inset`
      // escurecia o retângulo inteiro, inclusive as áreas transparentes).
      let layer: HTMLElement = imgbox;
      if (fx?.innerShadow) {
        layer = html(doc, 'div', 'nv-imgfx');
        layer.style.filter = `url(#${innerShadowFilter(defs, fx.innerShadow, { w, h })})`;
        layer.appendChild(imgbox);
      }
      if (fx?.softEdge && fx.softEdge.radius > 0) {
        if (rectMask) {
          const mask = softEdgeMaskCss(fx.softEdge.radius);
          setCss(imgbox, {
            'mask-image': mask,
            '-webkit-mask-image': mask,
            'mask-composite': 'intersect',
            '-webkit-mask-composite': 'source-in',
          });
        } else {
          imgbox.style.filter = `url(#${softEdgeFilter(defs, fx.softEdge.radius)})`;
        }
      }
      paint.appendChild(layer);
      videoBox = imgbox;
      this.imageEl = img;
      this.m.images.push(img);
    }
    if (o.kind === 'media' && o.media.type === 'video' && this.mediaEl) {
      (videoBox ?? paint.appendChild(html(doc, 'div', 'nv-imgbox'))).appendChild(this.mediaEl);
    }
    if (o.line) {
      const over = svg(doc, 'svg', { class: 'nv-svg', width: Math.max(w, 1), height: Math.max(h, 1) });
      over.setAttribute('aria-hidden', 'true');
      for (const gp of geom.paths) {
        if (!gp.stroke) continue;
        // contorno composto de imagem: INTEIRO por fora da foto, como no PowerPoint (ep1 s703)
        const compound =
          gp.fill !== 'none' ? compoundStroke(gp.d, o.line, box, defs, o.line.align === 'in' ? 'in' : 'out') : null;
        if (compound) {
          over.appendChild(compound);
          continue;
        }
        const pe = svg(doc, 'path', { d: gp.d, fill: 'none' });
        applyStroke(pe, o.line, box, defs);
        over.appendChild(pe);
      }
      paint.appendChild(over);
    }
    this.wantShadow = this.ownsPerspectiveShadow(true);
    this.applyPaintEffects(paint, o.effects, true, this.wantShadow);
    return paint;
  }

  buildGroup(o: GroupObject): HTMLElement {
    const paint = html(this.m.doc, 'div', 'nv-paint');
    this.applyPaintEffects(paint, o.effects, true);
    return paint;
  }

  buildMedia(o: MediaObject): void {
    const doc = this.m.doc;
    const el = doc.createElement(o.media.type === 'video' ? 'video' : 'audio');
    el.className = o.media.type === 'video' ? 'nv-media' : '';
    el.preload = this.m.ctx.mode === 'player' ? 'auto' : 'none';
    el.src = this.m.assets.mediaUrl(o.media.asset);
    el.loop = !!o.media.loop;
    el.volume = Math.max(0, Math.min(1, o.media.volume ?? 1));
    if (el instanceof HTMLVideoElement || o.media.type === 'video') {
      (el as HTMLVideoElement).playsInline = true;
      el.setAttribute('playsinline', '');
    }
    this.mediaEl = el;
    if (o.media.type === 'audio') {
      el.style.display = 'none';
      this.el.appendChild(el);
    }
    // "Ocultar quando não estiver tocando" vale na APRESENTAÇÃO (o jogo — `mode: 'player'`). No editor e nas imagens
    // paradas (miniaturas, capturas) a mídia nunca toca: escondida, ela sumia de vez — o ícone fica visível, como no
    // modo Normal do PowerPoint (W17, erick-06). O `Game.still` do runtime esconde por conta própria na captura.
    if (o.media.hideWhenStopped && this.m.ctx.mode === 'player') {
      // W19 (PPTX-11): ÁUDIO com a opção ("Ocultar durante a apresentação" do PowerPoint — `showWhenStopped="0"`, o
      // "Reproduzir em segundo plano") não aparece NUNCA na apresentação, nem tocando, e não recebe toque (antes o ícone
      // surgia com a música tocando e um toque nele a pausava). O vídeo segue a regra do nome: some só parado.
      if (o.media.type === 'audio') {
        this.mediaHidden = true;
        return;
      }
      const sync = (): void => {
        this.mediaHidden = el.paused || el.ended;
        if (this.paint) this.paint.style.visibility = this.mediaHidden ? 'hidden' : '';
        if (this.shadowEl) this.shadowEl.style.visibility = this.mediaHidden ? 'hidden' : '';
      };
      const events = ['play', 'playing', 'pause', 'ended', 'emptied'];
      for (const ev of events) el.addEventListener(ev, sync);
      this.m.cleanups.push(() => {
        for (const ev of events) el.removeEventListener(ev, sync);
      });
      this.mediaHidden = true;
    }
  }

  buildControl(o: ControlObject): void {
    const doc = this.m.doc;
    const c = o.control;
    const style = c.style ? runCss(c.style, this.m.text, 1) : null;
    if (c.type === 'textInput') {
      const input = html(doc, 'input', 'nv-input');
      input.type = c.password ? 'password' : 'text';
      if (c.numeric) input.inputMode = 'numeric';
      if (c.maxLength !== undefined) input.maxLength = c.maxLength;
      if (c.placeholder) input.placeholder = c.placeholder;
      input.dataset['variable'] = c.variable;
      input.setAttribute('aria-label', o.alt ?? o.name);
      input.autocomplete = 'off';
      input.spellcheck = false;
      if (style) {
        setCss(input, {
          'font-family': style['font-family'] ?? null,
          'font-size': style['font-size'] ?? null,
          'font-weight': style['font-weight'] ?? null,
          color: style['color'] ?? null,
          // F6 (L02; pendência do E14): itálico e sublinhado do `style` também no campo de texto
          'font-style': style['font-style'] ?? null,
          'text-decoration-line': style['text-decoration-line'] ?? null,
          'text-decoration-style': style['text-decoration-style'] ?? null,
          'text-decoration-color': style['text-decoration-color'] ?? null,
        });
      } else {
        input.style.fontFamily = cssFontStack('Arial', this.m.text.substitutions);
        input.style.fontSize = px(Math.max(8, o.h * 0.55));
      }
      if (this.m.ctx.mode !== 'player') {
        input.disabled = true;
        input.tabIndex = -1;
        input.style.pointerEvents = 'none';
      }
      this.content.appendChild(input);
      this.inputEl = input;
    } else if (c.type === 'meter') {
      this.buildMeter(o, c, style);
    } else {
      const label = html(doc, 'div', 'nv-label');
      if (style) setCss(label, style);
      else {
        // sem estilo (opcional no formato): a folha base tem `font-size: 0` no slide
        label.style.fontFamily = cssFontStack('Arial', this.m.text.substitutions);
        label.style.fontSize = px(Math.max(8, o.h * 0.55));
        label.style.color = '#000000';
      }
      this.content.appendChild(label);
      this.labelEl = label;
      this.refreshLabel();
    }
  }

  refreshLabel(): void {
    const o = this.object;
    if (!this.labelEl || o.kind !== 'control' || o.control.type !== 'label') return;
    if (this.worldText !== undefined) {
      this.labelEl.textContent = this.worldText;
      return;
    }
    let text = o.control.text;
    if (this.m.ctx.interpolate) {
      try {
        text = this.m.ctx.interpolate(text);
      } catch (e) {
        console.warn(`[vnbobo/render] template inválido "${text}":`, e);
      }
    }
    this.labelEl.textContent = text;
  }

  /**
   * F6 (L02): Contador/Barra (`control meter`, FORMATO §5.9.5) — `track` (o fundo inteiro), `fill` recortado na
   * fração para o lado de `direction` (`clip-path: inset()`, o mesmo do recorte do runtime), cantos `radius` e o
   * `label` por cima. Reavaliado no `refresh` (o jogo chama quando algo muda; a cada quadro com `slideTime()`).
   */
  private buildMeter(o: ControlObject, c: MeterControl, style: Record<string, string | null> | null): void {
    const doc = this.m.doc;
    const defs = this.m.defs;
    const w = Math.max(o.w, 1);
    const h = Math.max(o.h, 1);
    const box: Rect = { x: 0, y: 0, w: o.w, h: o.h };
    const radius = c.radius !== undefined && Number.isFinite(c.radius) && c.radius > 0 ? c.radius : 0;
    const wrap = html(doc, 'div', 'nv-meter');
    if (radius) wrap.style.borderRadius = px(radius);
    const layer = (fill: Fill): SVGElement => {
      const s = svg(doc, 'svg', { class: 'nv-svg', width: w, height: h });
      s.setAttribute('aria-hidden', 'true');
      const rect = svg(doc, 'rect', { x: 0, y: 0, width: w, height: h });
      applyFill(rect, svgPaint(fill, box, defs));
      s.appendChild(rect);
      return s;
    };
    if (c.track && c.track.type !== 'none') wrap.appendChild(layer(c.track));
    const fill = html(doc, 'div', 'nv-meter-fill');
    fill.appendChild(layer(c.fill));
    wrap.appendChild(fill);
    this.meterFill = fill;
    if (c.label !== undefined) {
      const label = html(doc, 'div', 'nv-meter-label');
      if (style) setCss(label, style);
      else {
        label.style.fontFamily = cssFontStack('Arial', this.m.text.substitutions);
        label.style.fontSize = px(Math.max(8, o.h * 0.55));
        label.style.color = '#000000';
      }
      wrap.appendChild(label);
      this.meterLabel = label;
    }
    this.content.appendChild(wrap);
    this.refreshMeter();
  }

  refreshMeter(): void {
    const o = this.object;
    if (!this.meterFill || o.kind !== 'control' || o.control.type !== 'meter') return;
    const c = o.control;
    const f = meterFraction(this.m.ctx, c);
    const clip = meterClip(f, c.direction);
    if (this.meterFill.style.clipPath !== clip) this.meterFill.style.clipPath = clip;
    this.meterFill.dataset['nvFraction'] = num(f);
    if (this.meterLabel && c.label !== undefined) {
      let text = c.label;
      if (this.m.ctx.interpolate) {
        try {
          text = this.m.ctx.interpolate(c.label);
        } catch (e) {
          console.warn(`[vnbobo/render] template inválido "${c.label}":`, e);
        }
      }
      if (this.meterLabel.textContent !== text) this.meterLabel.textContent = text;
    }
  }

  /** F6 (L02): reavalia o `imageExpr` (troca a pintura só quando a imagem muda). */
  refreshImageExpr(): void {
    const o = this.object;
    if (o.kind !== 'image' || o.imageExpr === undefined) return;
    const next = exprAsset(this.m.ctx, o.imageExpr);
    if (next === this.exprImage) return;
    this.exprImage = next;
    this.rebuildPaint();
  }

  buildRaster(): void {
    const o = this.object;
    if ((o.kind !== 'shape' && o.kind !== 'group') || !o.raster) return;
    const img = html(this.m.doc, 'img', 'nv-raster');
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    const b = o.raster.box ?? { x: 0, y: 0, w: o.w, h: o.h };
    placeBox(img, b.x, b.y, b.w, b.h);
    img.src = this.m.assets.imageUrl({ asset: o.raster.asset }, { w: b.w, h: b.h });
    this.m.images.push(img);
    this.content.appendChild(img);
    this.rasterEl = img;
  }

  /** Reavalia `visibleWhen`/`enabledWhen`, rótulos com template e (F6) barras e `imageExpr`. */
  refresh(): void {
    this.whenVisible = evalBool(this.m.ctx, this.object.visibleWhen);
    this.whenEnabled = evalBool(this.m.ctx, this.object.enabledWhen);
    this.applyVisibility();
    this.applyEnabled();
    this.refreshLabel();
    this.refreshMeter();
    this.refreshImageExpr();
  }
}

/** Remove `<video>`/`<audio>` de uma subárvore (cópia da pintura para a sombra). */
function removeMedia(el: Element): void {
  for (const c of Array.from(el.children)) {
    const tag = c.tagName.toLowerCase();
    if (tag === 'video' || tag === 'audio') c.remove();
    else removeMedia(c);
  }
}

/** Monta um objeto (e os filhos) dentro de `parentEl`. */
export function mountObject(
  o: SceneObject,
  parentEl: HTMLElement,
  parent: ObjectNode | null,
  m: MountContext,
): ObjectNode {
  const node = new ObjectNode(o, parent, m);
  node.index = m.nodes.length;
  m.nodes.push(node);
  const content = html(m.doc, 'div', 'nv-c');
  node.content = content;
  node.el.appendChild(content);
  const cam = 'effects' in o && o.effects?.scene3d ? scene3dTransform(o.effects.scene3d, m.ctx.project.stage.h) : null;
  if (cam) content.style.transform = cam;

  switch (o.kind) {
    case 'shape': {
      node.paint = node.buildShapePaint(o, node.worldImage);
      content.appendChild(node.paint);
      node.syncShadow();
      node.buildRaster();
      node.rebuildText();
      break;
    }
    case 'image': {
      node.rebuildPaint();
      break;
    }
    case 'media': {
      node.buildMedia(o);
      node.rebuildPaint();
      if (node.mediaHidden && node.paint) node.paint.style.visibility = 'hidden';
      if (node.mediaHidden && node.shadowEl) node.shadowEl.style.visibility = 'hidden';
      break;
    }
    case 'group': {
      const paint = node.buildGroup(o);
      node.paint = paint;
      content.appendChild(paint);
      for (const child of o.children) node.children.push(mountObject(child, paint, node, m));
      node.buildRaster();
      break;
    }
    case 'control':
      node.buildControl(o);
      break;
    case 'hotspot':
      break;
  }
  node.lastIndex = m.nodes.length - 1;
  node.applyRaster();
  node.applyAll();
  node.applyEnabled();
  parentEl.appendChild(node.el);
  return node;
}
