/**
 * Preferências de leitura e intensidade aplicadas ao que o jogo mostra (F8_DESENHO §5.4, FORMATO §7.5). PURO.
 *
 * - `effectAllowed(effect, prefs, player?)`: o efeito da timeline pode rodar? `Effect.intensity` × "Reduzir tremores"
 *   (`shake`), "Reduzir flashes" (`flash`) e "Reduzir movimento" (`motion` — e, com ela, as ÊNFASES REPETIDAS param:
 *   efeito `emph` com `repeat` > 1 ou infinito). O efeito pulado não roda: o objeto fica no estado final, como se ele
 *   tivesse terminado (o `compileTimeline` o deixa de fora). Cada decisão CONTA (`effectCounts`, por marca — os testes
 *   e o painel dev leem) e avisa os ouvintes (`onEffectDecision` — a vibração do `dom/effect-prefs.ts`). O jogo
 *   (`dom/game-runtime.ts#prepareTimeline`) chama a cada slide, com as preferências de AGORA do perfil.
 * - `prefsSlide(slide, prefs, player?)`: o slide RESOLVIDO com as preferências de leitura aplicadas antes do render —
 *   "Opacidade da caixa" (`boxOpacity`, nunca abaixo de `minBoxOpacityOf(player)`) e "Alto contraste" (`highContrast`:
 *   a caixa fica OPACA e o texto da fala ganha ≥ 7:1 sobre ela — `HIGH_CONTRAST_MIN`). É a 1ª metade do gancho
 *   `transformResolvedSlide` do `game-runtime.ts` (a 2ª é `sensitive.ts`). O resolvido pode vir do CACHE da fonte:
 *   devolve um objeto NOVO quando muda algo e o MESMO quando nada muda (o cru nunca é mutado).
 *
 * A troca das TRANSIÇÕES ("Reduzir flashes" → `flash` vira esmaecer; "Reduzir movimento" → Morph/empurrar/cobrir/
 * puxar/zoom viram esmaecer) mora em `dom/effect-prefs.ts` + `dom/browser.ts#runTransition`. Dono: F8.07.
 */
import {
  colorAlpha,
  contrastRatio,
  minBoxOpacityOf,
  parseColor,
  formatColor,
  withAlpha,
  type Color,
  type Effect,
  type EffectIntensity,
  type Fill,
  type ObjectId,
  type Paragraph,
  type PlayerPrefs,
  type PlayerSettings,
  type ResolvedSlide,
  type SceneObject,
} from '@vnbobo/format';

// ---------------------------------------------------------------------------
// Efeitos (Effect.intensity)
// ---------------------------------------------------------------------------

/** A marca que decide (a de `Effect.intensity`, ou `motion` para a ênfase repetida com "Reduzir movimento"). */
export type EffectMark = EffectIntensity;

/** Contagem de decisões por marca desde o último `resetEffectCounts` (efeitos sem marca não contam). */
export interface EffectCounts {
  /** Efeitos marcados que RODARAM (entraram na timeline). */
  ran: Record<EffectMark, number>;
  /** Efeitos marcados que foram PULADOS pela preferência. */
  skipped: Record<EffectMark, number>;
}

const zero = (): Record<EffectMark, number> => ({ shake: 0, flash: 0, motion: 0 });
let counts: EffectCounts = { ran: zero(), skipped: zero() };

/** Uma decisão do filtro sobre um efeito marcado (ou uma ênfase repetida). */
export interface EffectDecision {
  effect: Effect;
  mark: EffectMark;
  allowed: boolean;
}

const listeners = new Set<(d: EffectDecision) => void>();

/** As contagens do filtro (cópia). */
export function effectCounts(): EffectCounts {
  return { ran: { ...counts.ran }, skipped: { ...counts.skipped } };
}

/** Zera as contagens (testes; o painel dev). */
export function resetEffectCounts(): void {
  counts = { ran: zero(), skipped: zero() };
}

/** Ouve cada decisão do filtro (a vibração nos efeitos `shake`). Devolve o desligar. */
export function onEffectDecision(listener: (d: EffectDecision) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Ênfase que se repete (`emph` com `repeat` > 1 ou infinito): para com "Reduzir movimento". */
function repeatedEmphasis(effect: Effect): boolean {
  if (effect.class !== 'emph') return false;
  const r = effect.repeat;
  return r === 'indefinite' || (typeof r === 'number' && r > 1);
}

/** A marca de um efeito para estas preferências (`null` = o filtro não se importa com ele). */
function markOf(effect: Effect, prefs: Readonly<PlayerPrefs>): EffectMark | null {
  if (effect.intensity) return effect.intensity;
  if (prefs.reduceMotion === true && repeatedEmphasis(effect)) return 'motion';
  return null;
}

/** "Reduzir flashes": a preferência do jogador, senão o padrão do projeto, senão desligado. */
function reducesFlashes(prefs: Readonly<PlayerPrefs>, player?: Pick<PlayerSettings, 'reduceFlashes'>): boolean {
  return prefs.reduceFlashes ?? player?.reduceFlashes ?? false;
}

/** A preferência ligada recusa esta marca? */
export function intensityBlocked(
  mark: EffectMark,
  prefs: Readonly<PlayerPrefs>,
  player?: Pick<PlayerSettings, 'reduceFlashes'>,
): boolean {
  if (mark === 'shake') return prefs.reduceShake === true;
  if (mark === 'flash') return reducesFlashes(prefs, player);
  return prefs.reduceMotion === true;
}

/**
 * O efeito pode rodar com estas preferências? Sem marca (`Effect.intensity` ausente, nem ênfase repetida com
 * "Reduzir movimento"): sempre — e não conta. `player` = o padrão do projeto para "Reduzir flashes" (opcional).
 */
export function effectAllowed(
  effect: Effect,
  prefs: Readonly<PlayerPrefs>,
  player?: Pick<PlayerSettings, 'reduceFlashes'>,
): boolean {
  const mark = markOf(effect, prefs);
  if (mark === null) return true;
  const allowed = !intensityBlocked(mark, prefs, player);
  if (allowed) counts.ran[mark]++;
  else counts.skipped[mark]++;
  if (listeners.size) {
    const d: EffectDecision = { effect, mark, allowed };
    for (const l of listeners) {
      try {
        l(d);
      } catch {
        // um ouvinte quebrado nunca derruba a timeline
      }
    }
  }
  return allowed;
}

// ---------------------------------------------------------------------------
// Slide resolvido (caixa de fala: opacidade e alto contraste)
// ---------------------------------------------------------------------------

/** Contraste mínimo da fala sobre a caixa com "Alto contraste" (WCAG AAA). */
export const HIGH_CONTRAST_MIN = 7;

/** Cor da caixa quando ela não tem cor sólida (imagem, gradiente, sem preenchimento) e o alto contraste está ligado. */
export const HIGH_CONTRAST_BOX: Color = '#000000';

/**
 * O par (caixa opaca, texto) com contraste ≥ `HIGH_CONTRAST_MIN`: a cor da caixa sem alfa e o texto branco ou preto (o
 * de maior contraste); se nenhum dos dois chega lá (cinza médio), a caixa escurece até o branco chegar.
 */
export function highContrastPair(box: Color): { box: Color; text: Color } {
  let c = withAlpha(box, 1);
  const white = contrastRatio('#FFFFFF', c, '#FFFFFF');
  const black = contrastRatio('#000000', c, '#FFFFFF');
  if (white >= HIGH_CONTRAST_MIN && white >= black) return { box: c, text: '#FFFFFF' };
  if (black >= HIGH_CONTRAST_MIN) return { box: c, text: '#000000' };
  const rgb = parseColor(c);
  for (let k = 0.9; k > 0; k -= 0.1) {
    c = formatColor({ r: Math.round(rgb.r * k), g: Math.round(rgb.g * k), b: Math.round(rgb.b * k), a: 1 });
    if (contrastRatio('#FFFFFF', c, '#FFFFFF') >= HIGH_CONTRAST_MIN) return { box: c, text: '#FFFFFF' };
  }
  return { box: '#000000', text: '#FFFFFF' };
}

/** A opacidade EFETIVA da caixa: a preferência, nunca abaixo do mínimo do projeto (nem fora de 0..1); `null` = a do layout. */
export function effectiveBoxOpacity(
  prefs: Readonly<PlayerPrefs>,
  player?: Pick<PlayerSettings, 'minBoxOpacity'>,
): number | null {
  const v = prefs.boxOpacity;
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const min = Math.min(1, Math.max(0, minBoxOpacityOf(player ?? {})));
  return Math.min(1, Math.max(min, v));
}

/** O preenchimento com a opacidade `a` (sólido: o alfa da cor; gradiente: o de cada parada; o resto, igual). */
function fillWithOpacity(fill: Fill | undefined, a: number): Fill | undefined {
  if (!fill) return fill;
  if (fill.type === 'solid') return { ...fill, color: withAlpha(fill.color, a) };
  if (fill.type === 'gradient')
    return { ...fill, stops: fill.stops.map((s) => ({ ...s, color: withAlpha(s.color, a) })) };
  return fill;
}

/** A cor sólida de um preenchimento (`null` = não é sólido). */
function solidColor(fill: Fill | undefined): Color | null {
  return fill?.type === 'solid' ? fill.color : null;
}

/** Os parágrafos com todo texto na cor `color` (sem preenchimento especial). */
function recolorParagraphs(ps: readonly Paragraph[], color: Color): Paragraph[] {
  return ps.map((p) => ({
    ...p,
    runs: p.runs.map((r) => {
      const { fill: _fill, ...rest } = r;
      void _fill;
      return { ...rest, color };
    }),
  }));
}

type TextRole = 'dialogue' | 'speaker';

function textRoleOf(o: SceneObject): TextRole | null {
  if (o.kind !== 'shape' || !o.text) return null;
  const r = o.text.role;
  return r === 'dialogue' || r === 'speaker' ? r : null;
}

/** Aplica `fn` em cada objeto (grupos inclusive, de dentro para fora); devolve a MESMA lista quando nada muda. */
function mapObjects(list: readonly SceneObject[], fn: (o: SceneObject) => SceneObject): SceneObject[] {
  let changed = false;
  const out = list.map((o) => {
    let n = o;
    if (o.kind === 'group') {
      const kids = mapObjects(o.children, fn);
      if (kids !== o.children) n = { ...o, children: kids };
    }
    const m = fn(n);
    if (m !== o) changed = true;
    return m;
  });
  return changed ? out : (list as SceneObject[]);
}

/**
 * O slide resolvido com as preferências de leitura. Caixa = as vagas `box` do layout; sem vaga `box`, a forma da vaga
 * `dialogue` (e, no alto contraste, também toda forma com `text.role` `dialogue`/`speaker` — NVL e chat). Sem
 * preferência ligada (ou sem fala) devolve o MESMO objeto.
 */
export function prefsSlide(
  slide: ResolvedSlide,
  prefs: Readonly<PlayerPrefs>,
  player?: Pick<PlayerSettings, 'minBoxOpacity'>,
): ResolvedSlide {
  const contrast = prefs.highContrast === true;
  const opacity = contrast ? null : effectiveBoxOpacity(prefs, player);
  if (!contrast && opacity === null) return slide;
  const slots = slide.layout?.slots ?? [];
  if (!slots.length && !contrast) return slide;
  const boxes = new Set<ObjectId>(slots.filter((s) => s.role === 'box').map((s) => s.object));
  if (!boxes.size) for (const s of slots) if (s.role === 'dialogue') boxes.add(s.object);
  const speakers = new Set<ObjectId>(slots.filter((s) => s.role === 'speaker').map((s) => s.object));
  const dialogues = new Set<ObjectId>(slots.filter((s) => s.role === 'dialogue').map((s) => s.object));

  let objects: SceneObject[];
  if (opacity !== null) {
    objects = mapObjects(slide.slide.objects, (o) => {
      if (!boxes.has(o.id) || !('fill' in o) || !o.fill) return o;
      const f = fillWithOpacity(o.fill, opacity);
      return f === o.fill ? o : ({ ...o, fill: f } as SceneObject);
    });
  } else {
    // alto contraste: a cor da caixa decide o texto (a 1ª caixa sólida; senão preto)
    let boxColor: Color | null = null;
    const find = (list: readonly SceneObject[]): void => {
      for (const o of list) {
        if (boxColor) return;
        if (boxes.has(o.id) && 'fill' in o) boxColor = solidColor(o.fill);
        if (o.kind === 'group') find(o.children);
      }
    };
    find(slide.slide.objects);
    const main = highContrastPair(boxColor ?? HIGH_CONTRAST_BOX);
    objects = mapObjects(slide.slide.objects, (o) => {
      const role = textRoleOf(o);
      const isBox = boxes.has(o.id);
      const isText = role !== null || dialogues.has(o.id) || speakers.has(o.id);
      if (!isBox && !isText) return o;
      let n: SceneObject = o;
      let textColor = main.text;
      if (n.kind === 'shape' || n.kind === 'image') {
        const own = solidColor(n.fill);
        if (isBox) n = { ...n, fill: { type: 'solid', color: main.box } } as SceneObject;
        else if (own && colorAlpha(own) > 0) {
          // placa própria (nome do falante, balão do chat): opaca, com o par dela
          const p = highContrastPair(own);
          n = { ...n, fill: { type: 'solid', color: p.box } } as SceneObject;
          textColor = p.text;
        } else if (role === 'dialogue' && !boxes.size) {
          n = { ...n, fill: { type: 'solid', color: main.box } } as SceneObject;
        }
      }
      if (n.kind === 'shape' && n.text && (role !== null || dialogues.has(o.id) || speakers.has(o.id)))
        n = { ...n, text: { ...n.text, paragraphs: recolorParagraphs(n.text.paragraphs, textColor) } };
      return n;
    });
  }
  if (objects === slide.slide.objects) return slide;
  return { ...slide, slide: { ...slide.slide, objects } };
}
