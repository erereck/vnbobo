/**
 * O que o slide IMPORTADO promete (sem navegador): objetos com a caixa no palco, efeitos com a
 * janela de tempo e a "forma" da animação (canais: aparecer, mover, escalar, girar, esmaecer,
 * recortar), transição esperada no player. A sonda no Edge mede o que o player EXECUTA e
 * `analyze.ts` compara os dois.
 *
 * Usa as regras normativas compartilhadas (`iterationUnits`,
 * `worldBounds` e `transitionDurationMs` do formato) — mesma semântica do player, escrita uma vez.
 */
import {
  RENDERED_ANIM_FILTERS,
  STAGE_DEFAULT,
  iterationUnits,
  transitionDurationMs,
  worldBounds,
  type Behavior,
  type Effect,
  type ObjectId,
  type Placement,
  type Rect,
  type Scene3D,
  type SceneObject,
  type Slide,
  type Transition,
} from '@vnbobo/format';

/** Canais de animação observáveis no DOM. */
export type Channel = 'vis' | 'move' | 'scale' | 'rotate' | 'fade' | 'clip';
export const CHANNELS: readonly Channel[] = ['vis', 'move', 'scale', 'rotate', 'fade', 'clip'];

export interface ExpectedObject {
  id: ObjectId;
  kind: SceneObject['kind'];
  parent: ObjectId | null;
  /** Profundidade (0 = topo) e ordem de desenho (DFS). */
  depth: number;
  order: number;
  /** Caixa no palco (pt), sem animação (`worldBounds`). */
  world: Rect;
  hidden: boolean;
  /** Tem `visibleWhen` (lógica do jogo decide na hora). */
  conditional: boolean;
  /** `shapeId` original (`origin.shapeId`); ausente em objetos criados fora do PowerPoint. */
  shapeId?: number;
  /** Texto com conteúdo (não só espaços). */
  hasText: boolean;
  autofit?: 'none' | 'shape' | 'normal';
  wrap?: boolean;
  /** Imagem GIF/WebP animada (congelada na captura). */
  animatedImage?: boolean;
  /** Mídia que some quando parada. */
  hideWhenStopped?: boolean;
  /** Objeto girado (texto medido só sem rotação). */
  rotated: boolean;
  /** Câmera 3D (`scene3d`) no objeto, num ancestral ou no texto: o DOM é projetado (caixa e texto medidos não comparam). */
  camera3d: boolean;
  /** Forma com preenchimento ou contorno visível (o texto que sai dela aparece "fora do balão"). */
  painted: boolean;
  /** Fonte AUTORADA do 1º trecho com texto (a do PowerPoint; o player usa a substituta). */
  font?: string;
  /** Fontes AUTORADAS de todos os trechos com texto. */
  fonts: string[];
  /** Maior tamanho de letra dos trechos com texto (pt), já com o `fontScale` do autofit. */
  maxSize: number;
  /** Texto só em escrita latina (sem RTL/CJK/árabe…): a substituta de métrica compatível quebra as linhas igual. */
  latinText: boolean;
}

export interface ExpectedEffect {
  /** Posição na lista (ordem da timeline: principal, depois interativas). */
  ordinal: number;
  id?: number;
  object: ObjectId;
  cls: Effect['class'];
  presetId?: number;
  presetSubtype?: number;
  /** `main:<i>` ou `int:<s>:<i>` (chave do runtime). */
  group: string;
  trigger: 'auto' | 'click';
  /** Início/fim relativos ao início do grupo (ms); `end` = Infinity em repetição infinita. */
  start: number;
  end: number;
  /** Instante (relativo ao grupo) em que o alvo deve APARECER (entrada) ou SUMIR (saída). */
  visAt?: number;
  /** Canais que a animação deve mover. */
  channels: Channel[];
  /** Alvo é parte do texto (letras/palavras/parágrafos) ou só o fundo. */
  partial: 'letters' | 'words' | 'paragraphs' | 'background' | null;
  /** Quantas partes iteradas (typewriter). */
  parts: number;
  /** Repete (repetição ≠ 1, infinita ou ida-e-volta): posição final e saltos não se conferem. */
  repeats: boolean;
  /** Duração de UMA volta (ms, com ida-e-volta e velocidade): a janela mínima de um efeito infinito. */
  iterMs: number;
  /** Deslocamento esperado do caminho de movimento (pt), quando houver um só caminho simples. */
  path?: { dx: number; dy: number };
  /** Comportamentos que o runtime não desenha (ex. cor), filtros aproximados. */
  approx: string[];
}

export interface ExpectedTransition {
  type: Transition['type'];
  dir?: string;
  throughBlack?: boolean;
  /** Implementação do player (`runTransition`): o que se vê. */
  kind: string;
  /** `exata` = tipo implementado; `aproximada` = CSS simples; `esmaecer` = exótica → esmaecer. */
  fidelity: 'exata' | 'aproximada' | 'esmaecer' | 'corte';
  ms: number;
  original?: string;
}

export interface ExpectedSlide {
  slide: Slide;
  objects: ExpectedObject[];
  byId: Map<ObjectId, ExpectedObject>;
  effects: ExpectedEffect[];
  transition: ExpectedTransition | null;
}

/** Tipo de transição → o que `runTransition` (runtime/dom/browser.ts) desenha. */
export function transitionKind(t: Transition | undefined): ExpectedTransition | null {
  if (!t || t.type === 'cut') return null;
  const ms = transitionDurationMs(t);
  const base = {
    type: t.type,
    ...(t.dir !== undefined ? { dir: t.dir } : {}),
    ...(t.throughBlack ? { throughBlack: true } : {}),
    ...(t.original !== undefined ? { original: t.original } : {}),
  };
  switch (t.type) {
    case 'fade':
      return { ...base, kind: t.throughBlack ? 'fadeBlack' : 'fade', fidelity: 'exata', ms };
    case 'morph':
      return { ...base, kind: 'morph', fidelity: 'exata', ms };
    case 'push':
    case 'wipe':
    case 'flash':
      return { ...base, kind: t.type, fidelity: 'exata', ms };
    case 'cover':
    case 'pull':
    case 'split':
    case 'zoom':
    case 'circle':
      return { ...base, kind: t.type, fidelity: 'aproximada', ms };
    default:
      // `dissolve`/`other`: o player esmaece (via preto se `throughBlack`), `other` com pelo
      // menos `fallbackTransitionMs`
      return { ...base, kind: t.throughBlack ? 'fadeBlack' : 'fade', fidelity: 'esmaecer', ms };
  }
}

/** Deslocamento (frações do slide) do fim de um caminho SVG M/L/C/Z em relação ao início. */
export function pathDisplacement(d: string): { dx: number; dy: number; closed: boolean } | null {
  const tokens = d.match(/[MLCZmlcz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return null;
  const nums: number[] = [];
  let closed = false;
  for (const tk of tokens) {
    if (/^[Zz]$/.test(tk)) closed = true;
    else if (!/^[MLCmlc]$/.test(tk)) nums.push(Number(tk));
  }
  if (nums.length < 2) return null;
  const x0 = nums[0] as number;
  const y0 = nums[1] as number;
  const x1 = nums[nums.length - 2] as number;
  const y1 = nums[nums.length - 1] as number;
  if (closed) return { dx: 0, dy: 0, closed };
  return { dx: x1 - x0, dy: y1 - y0, closed };
}

/**
 * Duração NATURAL de um efeito — CÓPIA de `effectNaturalDuration` (`@vnbobo/runtime`, core/timeline):
 * o barril do runtime traz o código de DOM e a CLI importa esta ferramenta sem a lib DOM (Pedido:
 * expor `@vnbobo/runtime/core`). Um teste confere as duas com os mesmos comportamentos.
 */
export function naturalDurationMs(behaviors: readonly Behavior[]): number {
  let d = 0;
  for (const b of behaviors) {
    const dur = b.dur === 'indefinite' ? 0 : b.dur;
    const reps = typeof b.repeat === 'number' ? b.repeat : 1;
    d = Math.max(d, b.delay + dur * reps * (b.autoReverse ? 2 : 1));
  }
  return d;
}

const ATTR_CHANNEL: Readonly<Record<string, Channel>> = {
  ppt_x: 'move',
  ppt_y: 'move',
  ppt_w: 'scale',
  ppt_h: 'scale',
  r: 'rotate',
  'style.rotation': 'rotate',
  'style.opacity': 'fade',
  'style.visibility': 'vis',
};

/** Valores de um `anim` que de fato mudam (de "#ppt_x" para "#ppt_x" não move nada). */
function animVaries(b: Extract<Behavior, { type: 'anim' }>): boolean {
  const vals: string[] = [];
  if (b.keyframes?.length) for (const k of b.keyframes) vals.push(`${String(k.value)}|${k.fmla ?? ''}`);
  else {
    if (b.by !== undefined) return true;
    if (b.from !== undefined) vals.push(String(b.from));
    if (b.to !== undefined) vals.push(String(b.to));
    // só `to` (sem `from`): parte do valor atual
    if (b.from === undefined) return true;
  }
  return new Set(vals).size > 1;
}

function behaviorChannel(b: Behavior, approx: string[]): Channel | null {
  switch (b.type) {
    case 'set': {
      const c = ATTR_CHANNEL[b.attr];
      if (!c) approx.push(`set ${b.attr}`);
      // `set` de atributo numérico é um salto (não um canal contínuo): só a visibilidade conta
      return c === 'vis' ? 'vis' : null;
    }
    case 'anim': {
      if (b.valueType === 'clr') {
        approx.push(`anim ${b.attr} (cor)`);
        return null;
      }
      const c = ATTR_CHANNEL[b.attr];
      if (!c) {
        approx.push(`anim ${b.attr}`);
        return null;
      }
      return animVaries(b) ? c : null;
    }
    case 'animEffect': {
      const base = b.filter.split('(')[0]?.trim() ?? '';
      if (!(RENDERED_ANIM_FILTERS as readonly string[]).includes(base)) {
        approx.push(`filtro ${b.filter}`);
        return 'fade';
      }
      return base === 'fade' ? 'fade' : 'clip';
    }
    case 'animMotion':
      return 'move';
    case 'animScale':
      return 'scale';
    case 'animRot': {
      const varies = (b.by !== undefined && b.by !== 0) || (b.to !== undefined && b.to !== (b.from ?? 0));
      return varies ? 'rotate' : null;
    }
    case 'cmd':
      return null;
    case 'unsupported':
      approx.push(b.element);
      return null;
  }
}

function isIndefinite(e: Effect): boolean {
  return e.repeat === 'indefinite' || e.behaviors.some((b) => b.repeat === 'indefinite' || b.dur === 'indefinite');
}

interface EffectCtx {
  slide: Slide;
  group: string;
  trigger: 'auto' | 'click';
  ordinal: number;
  slideW: number;
  slideH: number;
}

function expectEffect(e: Effect, c: EffectCtx, objects: Map<ObjectId, SceneObject>): ExpectedEffect {
  const approx: string[] = [];
  const channels = new Set<Channel>();
  // só os comportamentos do PRÓPRIO alvo (os com `target` diferente animam outro objeto)
  const own = e.behaviors.filter(
    (b) =>
      !b.target ||
      (b.target.object === e.target.object &&
        b.target.background === e.target.background &&
        JSON.stringify(b.target.paragraphs) === JSON.stringify(e.target.paragraphs)),
  );
  for (const b of own) {
    const ch = behaviorChannel(b, approx);
    if (ch) channels.add(ch);
  }
  const D = naturalDurationMs(e.behaviors);
  const reps = e.repeat === 'indefinite' ? Number.POSITIVE_INFINITY : Math.max(0, e.repeat ?? 1);
  const speed = e.speed !== undefined && e.speed > 0 ? e.speed : 1;
  const total = isIndefinite(e) ? Number.POSITIVE_INFINITY : D * (e.autoReverse ? 2 : 1) * reps;
  // partes do typewriter (mesma definição do runtime: `iterationUnits`)
  let parts = 1;
  let partial: ExpectedEffect['partial'] = null;
  const obj = objects.get(e.target.object);
  const paragraphs = obj && obj.kind === 'shape' ? (obj.text?.paragraphs ?? []) : [];
  if (e.target.background) partial = 'background';
  else if (e.iterate && e.iterate.type !== 'element' && paragraphs.length) {
    const units = iterationUnits(paragraphs, e.iterate.type).filter(
      (u) => !e.target.paragraphs || (u.paragraph >= e.target.paragraphs[0] && u.paragraph <= e.target.paragraphs[1]),
    );
    if (units.length) {
      parts = units.length;
      partial = e.iterate.type === 'letter' ? 'letters' : 'words';
    }
  }
  if (!partial && (e.target.paragraphs || e.target.chars)) partial = e.target.chars ? 'letters' : 'paragraphs';
  let interval = 0;
  if (partial === 'letters' || partial === 'words') {
    const iv = e.iterate?.interval;
    if (iv) interval = 'ms' in iv ? iv.ms : iv.fraction * D;
  }
  const start = e.delay;
  const end = start + (parts - 1) * interval + total / speed;
  // instante de aparecer/sumir: o `set style.visibility` do próprio alvo, se houver
  let visAt: number | undefined;
  const setVis = own.find((b) => b.type === 'set' && b.attr === 'style.visibility');
  if (e.class === 'entr') visAt = start + (setVis ? setVis.delay / speed : 0);
  else if (e.class === 'exit')
    visAt = setVis && setVis.dur !== 'indefinite' ? start + (setVis.delay + setVis.dur) / speed : end;
  // caminho de movimento: um só, sem repetição
  let path: ExpectedEffect['path'];
  const motions = own.filter((b) => b.type === 'animMotion');
  const repeats =
    reps !== 1 ||
    !!e.autoReverse ||
    isIndefinite(e) ||
    own.some((b) => (b.repeat !== undefined && b.repeat !== 1) || b.autoReverse);
  if (motions.length === 1 && !repeats) {
    const d = pathDisplacement((motions[0] as Extract<Behavior, { type: 'animMotion' }>).path);
    if (d && !d.closed) path = { dx: d.dx * c.slideW, dy: d.dy * c.slideH };
  }
  return {
    ordinal: c.ordinal,
    ...(e.id !== undefined ? { id: e.id } : {}),
    object: e.target.object,
    cls: e.class,
    ...(e.presetId !== undefined ? { presetId: e.presetId } : {}),
    ...(e.presetSubtype !== undefined ? { presetSubtype: e.presetSubtype } : {}),
    group: c.group,
    trigger: c.trigger,
    start,
    end,
    ...(visAt !== undefined ? { visAt } : {}),
    channels: [...channels],
    partial,
    parts,
    repeats,
    iterMs: (D * (e.autoReverse ? 2 : 1)) / speed,
    ...(path ? { path } : {}),
    approx,
  };
}

/**
 * Objetos OCULTOS no estado inicial que a sonda da timeline revela pelo mundo (`visible: true`,
 * como uma ação do jogo faria) para conferir os efeitos deles: o alvo e os ancestrais ocultos.
 * Fica de fora a cadeia com `visibleWhen` (a lógica decide) e a mídia "ocultar quando parada".
 */
export function revealForProbe(exp: ExpectedSlide, targets: readonly ObjectId[]): ObjectId[] {
  const out = new Set<ObjectId>();
  for (const id of targets) {
    const chain: ExpectedObject[] = [];
    for (let cur = exp.byId.get(id); cur; cur = cur.parent ? exp.byId.get(cur.parent) : undefined) chain.push(cur);
    if (chain.some((c) => c.conditional || c.hideWhenStopped)) continue;
    for (const c of chain) if (c.hidden) out.add(c.id);
  }
  return [...out];
}

/**
 * A câmera 3D projeta (muda o desenho)? `orthographicFront` sem rotação é a identidade: o DOM
 * fica plano e a caixa/texto medidos continuam comparáveis.
 */
export function projects(s: Scene3D | undefined): boolean {
  if (!s) return false;
  return (
    s.camera !== 'orthographicFront' || (s.lat ?? 0) % 360 !== 0 || (s.lon ?? 0) % 360 !== 0 || (s.rev ?? 0) % 360 !== 0
  );
}

/** Escrita latina (com diacríticos combinantes), pontuação e símbolos comuns (o resto pode cair em fonte de reserva). */
const LATIN =
  /^[\u0000-\u024F\u0300-\u036F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20CF\u2100-\u214F\u2190-\u21FF\u25A0-\u25FF\u2600-\u27BF]*$/u;

/** Cor `#RRGGBB[AA]` com alfa > 0. */
const opaque = (c: string): boolean => c.length < 9 || c.slice(7, 9).toUpperCase() !== '00';

/** O objeto pinta a própria caixa (preenchimento ou contorno visível)? */
export function paintedBox(o: SceneObject): boolean {
  if (o.kind === 'image' || o.kind === 'media' || o.kind === 'control') return true;
  if (o.kind !== 'shape') return false;
  const f = o.fill;
  const filled =
    f.type === 'image' || f.type === 'pattern' || f.type === 'gradient' || (f.type === 'solid' && opaque(f.color));
  const lined = !!o.line && (o.line.fill.type !== 'solid' || opaque(o.line.fill.color));
  return filled || lined;
}

/** Expectativas de um slide importado. */
export function expectSlide(
  slide: Slide,
  opts: { stage?: { w: number; h: number }; animatedAssets?: ReadonlySet<string> } = {},
): ExpectedSlide {
  const stage = opts.stage ?? STAGE_DEFAULT;
  const objects: ExpectedObject[] = [];
  const byId = new Map<ObjectId, ExpectedObject>();
  const all = new Map<ObjectId, SceneObject>();
  let order = 0;
  const walk = (
    list: readonly SceneObject[],
    chain: Placement[],
    parent: ObjectId | null,
    depth: number,
    camera: boolean,
  ): void => {
    for (const o of list) {
      const fx =
        o.kind === 'shape' || o.kind === 'image' || o.kind === 'group' || o.kind === 'media' ? o.effects : undefined;
      const camera3d = camera || projects(fx?.scene3d) || (o.kind === 'shape' && projects(o.text?.scene3d));
      const myChain = [...chain, o];
      const text = o.kind === 'shape' ? o.text : undefined;
      const firstRun = text?.paragraphs.flatMap((p) => p.runs).find((r) => r.text.trim() !== '');
      const hasText = !!firstRun;
      const rotated = myChain.some((p) => (p.rot ?? 0) % 360 !== 0);
      const eo: ExpectedObject = {
        id: o.id,
        kind: o.kind,
        parent,
        depth,
        order: order++,
        world: worldBounds(myChain),
        hidden: !!o.hidden,
        conditional: o.visibleWhen !== undefined,
        ...(o.origin?.shapeId !== undefined ? { shapeId: o.origin.shapeId } : {}),
        hasText,
        ...(firstRun?.font ? { font: firstRun.font } : {}),
        maxSize:
          Math.max(
            0,
            ...(text?.paragraphs ?? []).flatMap((p) => p.runs.filter((r) => r.text.trim() !== '').map((r) => r.size)),
          ) * (text?.fontScale ?? 1),
        fonts: [
          ...new Set(
            (text?.paragraphs ?? []).flatMap((p) => p.runs.filter((r) => r.text.trim() !== '').map((r) => r.font)),
          ),
        ],
        latinText: (text?.paragraphs ?? []).every((p) => p.runs.every((r) => LATIN.test(r.text))),
        ...(text ? { autofit: text.autofit, wrap: text.wrap } : {}),
        ...(o.kind === 'image' && opts.animatedAssets?.has(o.image.asset) ? { animatedImage: true } : {}),
        ...(o.kind === 'media' && o.media.hideWhenStopped ? { hideWhenStopped: true } : {}),
        rotated,
        camera3d,
        painted: paintedBox(o),
      };
      objects.push(eo);
      byId.set(o.id, eo);
      all.set(o.id, o);
      if (o.kind === 'group') walk(o.children, myChain, o.id, depth + 1, camera3d);
    }
  };
  walk(slide.objects, [], null, 0, false);

  const effects: ExpectedEffect[] = [];
  let ordinal = 0;
  const tl = slide.timeline;
  tl?.main.forEach((g, i) => {
    for (const e of g.effects)
      effects.push(
        expectEffect(
          e,
          { slide, group: `main:${i}`, trigger: g.trigger, ordinal: ordinal++, slideW: stage.w, slideH: stage.h },
          all,
        ),
      );
  });
  tl?.interactive?.forEach((q, s) => {
    q.groups.forEach((g, i) => {
      for (const e of g.effects)
        effects.push(
          expectEffect(
            e,
            { slide, group: `int:${s}:${i}`, trigger: 'click', ordinal: ordinal++, slideW: stage.w, slideH: stage.h },
            all,
          ),
        );
    });
  });
  return { slide, objects, byId, effects, transition: transitionKind(slide.transition) };
}
