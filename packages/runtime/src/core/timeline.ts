/**
 * Intérprete de timeline (PURO): compila a `Timeline` de um slide numa lista de trilhas e
 * AMOSTRA o estado visual de cada alvo num instante `t`. Não toca no DOM: o jogo aplica o
 * resultado via `ObjectHandle.setVisual` do renderer. Testável em Node.
 *
 * Semântica NORMATIVA: topo de `@vnbobo/format/src/types/timeline.ts` (progresso
 * p → smilEase → tmFilter; `fill` padrão; `Iterate`; `Keyframe`) e `Advance` em `slide.ts`
 * (passos, grupos `click` disparados pelo `afterMs`). O protótipo `player_template.html` é
 * referência de comportamento EXCETO num ponto: lá `$` numa fórmula de quadro-chave é o
 * progresso — ERRADO (inverte o Bounce); aqui `$` é o VALOR interpolado (`keyframeValue`).
 *
 * Resumo:
 * - início de cada efeito = início do grupo + `Effect.delay` (+ deslocamento da parte em
 *   `iterate`: índice × intervalo; `interval.fraction` × `effectNaturalDuration`);
 *   partes de texto = `iterationUnits` do formato (a MESMA divisão que o render faz);
 * - repetição/ida-e-volta/accel/decel/tmFilter no nível do efeito e do comportamento;
 * - `set` de visibilidade: o mais recente vence; alvo cuja PRIMEIRA classe é `entr`
 *   começa oculto; `fill` explícito `remove` volta ao valor de baixo quando o comportamento
 *   termina;
 * - `fill` AUSENTE no comportamento (regra NORMATIVA de FORMATO §7.1, emendada no fim da onda 1
 *   a partir do Pedido 3 do T07 — ver `BEHAVIOR_FILL_DEFAULT`): o valor final fica CONGELADO até
 *   o fim do EFEITO e sai quando o efeito termina (o Bounce encadeia comportamentos sem `fill`
 *   que partem do valor deixado pelo anterior; as saídas do PowerPoint gravam a posição sem
 *   `fill` para o objeto voltar ao lugar depois de sair);
 * - mundo `visible:false`/`visibleWhen` falso vencem a timeline (ela não mostra o objeto);
 * - `anim` com quadros-chave/expressões: `#ppt_x` etc. = geometria BASE do alvo em frações do
 *   slide; `ppt_x` SEM `#` = valor ATUAL do canal (o de baixo no sanduíche; regra NORMATIVA de
 *   FORMATO §9, emendada no fim da onda 1 — ver `BARE_PPT_IS_CURRENT`) — as saídas do
 *   PowerPoint partem de onde o objeto está; `animEffect` (fade/wipe/circle/box/barn/diamond; outros → fade; `wipe(lado)`
 *   REVELA a partir desse lado na entrada e ESCONDE a partir desse lado na saída),
 *   `animMotion` (caminho percorrido por comprimento de arco), `animScale`, `animRot`,
 *   `cmd` (dispara uma vez — devolvido em `commands`);
 * - `autoEnd` = fim do grupo automático ignorando repetições infinitas (para o auto-avanço).
 *
 * COMPOSIÇÃO (T07, modelo "sanduíche" do SMIL): por alvo e por canal (centro x/y, tamanho
 * w/h, rotação, escala, opacidade, visibilidade e o DESLOCAMENTO de movimento), as
 * contribuições ativas (ou mantidas por `fill`) são aplicadas da MENOR para a MAIOR
 * prioridade (início mais cedo primeiro; empate = ordem no documento; o início é medido em
 * `TriggerState.priority` quando houver — o toque que completa a timeline não muda a ordem).
 * `set`, `anim` com valores/quadros-chave e `from/to` SUBSTITUEM o valor de baixo (`to` sem
 * `from` parte do valor de baixo); `by` e `animRot by` SOMAM; `animScale by` MULTIPLICA;
 * `animEffect` (filtro) multiplica a opacidade ou recorta, só enquanto ativo. Rotação e
 * escala são relativas à pose base do objeto.
 * MOVIMENTO (`animMotion`): canal próprio, como o `animateMotion` do SMIL (transformação
 * suplementar): o caminho mais recente SUBSTITUI os de baixo (`additive: sum` soma) — dois
 * caminhos encadeados não somam (o PowerPoint grava o 2º a partir do fim do 1º, relativo à
 * posição ORIGINAL) — e o deslocamento resultante soma por cima de `ppt_x`/`ppt_y`.
 *
 * ECONOMIA (celular): um ALVO cujas trilhas disparadas já terminaram todas (sem repetição
 * infinita) não muda mais até outro disparo, outro palco ou outra caixa base — `sampleTimeline`
 * reaproveita o estado dele (memória por timeline compilada e por alvo, esvaziada quando os
 * gatilhos mudam; a caixa base é conferida a cada quadro; `hiddenObjects` é aplicado sempre).
 * Assim a timeline assentada (o slide esperando o toque) e as letras já escritas de um
 * typewriter custam quase nada; só o que ainda anima é recalculado.
 *
 * RELÓGIO DO SLIDE (`createSlideClock`): passos de `afterMs`, grupos `auto` encadeados,
 * pipeline do toque (1º toque completa) e sequências interativas, também puros.
 */
import {
  compileExpr,
  findObject,
  iterationUnits,
  type Advance,
  type AnimBehavior,
  type AnimValue,
  type Behavior,
  type CompiledExpr,
  type Effect,
  type EffectClass,
  type EffectGroup,
  type EffectTarget,
  type EvalContext,
  type Keyframe,
  type Ms,
  type ObjectId,
  type Paragraph,
  type Rect,
  type SetBehavior,
  type Slide,
  type TextUnit,
  type TimeFilter,
} from '@vnbobo/format';
import { createRng } from './rng.ts';
import { motionPointAt, parseMotionPath, type MotionPath } from './motion-path.ts';

/**
 * Chave de alvo animável: `"<objectId>"` (objeto), `"<objectId>#bg"` (fundo),
 * `"<objectId>#p<i>"` (parágrafo), `"<objectId>#w<i>"` (palavra), `"<objectId>#l<i>"` (letra).
 * Índices de palavra/letra são GLOBAIS no objeto (atravessam parágrafos), na ordem de
 * `iterationUnits`.
 */
export type TargetKey = string;

/** Estado visual por alvo (mesma forma do `VisualState` do renderer, sem depender dele). */
export interface SampledVisual {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rot: number;
  opacity: number;
  visible: boolean | null;
  clip: string | null;
}

/** Quantas partes de texto cada objeto tem (o renderer informa após dividir o texto). */
export type TextPartCounts = (object: ObjectId) => { letters: number; words: number; paragraphs: number } | null;

/** Grupo compilado (sequência principal ou interativa). */
export interface CompiledGroup {
  /** Chave em `TriggerState.started`: `main:<i>` ou `int:<seq>:<i>`. */
  readonly key: string;
  readonly trigger: 'auto' | 'click';
  /** Fim natural (ms desde o início do grupo), sem repetições infinitas. */
  readonly end: Ms;
}

export interface CompiledInteractive {
  readonly trigger: ObjectId;
  readonly restart: 'always' | 'whenNotActive' | 'never';
  readonly groups: readonly CompiledGroup[];
}

export interface CompiledTimeline {
  /** Fim do grupo automático (ms), sem contar repetições infinitas. */
  readonly autoEnd: Ms;
  /** Há efeitos com repetição infinita (o slide nunca "termina" visualmente). */
  readonly hasInfinite: boolean;
  /** Número de grupos `click` da sequência principal. */
  readonly clickGroups: number;
  /** Todas as chaves de alvo animadas (para o jogo preparar os handles). */
  readonly targets: readonly TargetKey[];
  /** Grupos da sequência principal, na ordem. */
  readonly main: readonly CompiledGroup[];
  /** Sequências interativas (um gatilho cada). */
  readonly interactive: readonly CompiledInteractive[];
  /** O que foi ignorado/aproximado (atributo desconhecido, expressão inválida…), sem repetição. */
  readonly warnings: readonly string[];
}

/** Instantes de início de grupos disparados (relativos ao início da timeline). */
export interface TriggerState {
  /** `main:<i>` ou `int:<seq>:<i>` → ms em que começou. `main:0` automático = 0. */
  readonly started: ReadonlyMap<string, Ms>;
  /**
   * Início de cada grupo na escala de PRIORIDADE do sanduíche (opcional; ausente = `started`).
   * Completar a timeline (toque) puxa `started` para trás por quantias DIFERENTES em cada
   * grupo; a prioridade não pode seguir esse deslocamento, senão um grupo POSTERIOR completado
   * ficaria abaixo de um anterior e o toque não chegaria ao estado final. `createSlideClock`
   * mantém aqui o início natural (e põe os grupos disparados depois do toque acima de tudo
   * que foi completado).
   */
  readonly priority?: ReadonlyMap<string, Ms>;
}

export interface TimelineSample {
  visuals: Map<TargetKey, SampledVisual>;
  /** Comandos de mídia que cruzaram o instante desde a amostra anterior. */
  commands: { target: ObjectId; cmd: string }[];
}

export interface SampleOptions {
  /**
   * Objetos escondidos pelo MUNDO (`visible:false`) ou por `visibleWhen` falso: a timeline
   * não os mostra (`visible: false` em todas as chaves do objeto).
   */
  hiddenObjects?: (object: ObjectId) => boolean;
}

// ---------------------------------------------------------------------------
// Compilação
// ---------------------------------------------------------------------------

type Channel = 'x' | 'y' | 'w' | 'h' | 'rot' | 'opacity' | 'vis';

/**
 * Canal de cada atributo conhecido: os de `NUMERIC_ANIM_ATTRS` (formato) são numéricos e
 * `style.visibility` é `vis`. Os filtros desenhados (`filterClip`) são os de
 * `RENDERED_ANIM_FILTERS`. Um teste de `core-runtime` confere as duas fontes contra este arquivo.
 */
const ATTR_CHANNEL: Readonly<Record<string, Channel>> = {
  ppt_x: 'x',
  ppt_y: 'y',
  ppt_w: 'w',
  ppt_h: 'h',
  r: 'rot',
  'style.rotation': 'rot',
  'style.opacity': 'opacity',
  'style.visibility': 'vis',
};

/**
 * `fill` de um comportamento SEM `fill` — a regra NORMATIVA de FORMATO §7.1 e do comentário de
 * `BehaviorBase.fill` (`format/src/types/timeline.ts`), emendada pelo arquiteto no fim da onda 1
 * (Pedido 3 do T07, `docs/CONTRATO_MUDANCAS.md`): `'untilEffectEnd'` = o valor final fica
 * congelado enquanto o EFEITO dura e sai quando o efeito termina. Não é mais desvio. A outra
 * opção (`'remove'`, o texto ANTERIOR do formato: sai no fim do próprio comportamento) fica só
 * como gancho de calibração: com ela o Bounce do PowerPoint (entrada e saída 26) salta no meio —
 * o achatamento `animScale to [1, 0,6]` some antes do `to [1, 1]` seguinte, e a queda da saída
 * (`ppt_y` → `ppt_y+0.333`) volta ao lugar antes dos quiques que partem dela — e os testes do
 * Bounce falham de propósito.
 */
const BEHAVIOR_FILL_DEFAULT: 'untilEffectEnd' | 'remove' = 'untilEffectEnd';

/**
 * `ppt_x/y/w/h` SEM `#` numa fórmula = valor ATUAL do canal (o de baixo no sanduíche), com
 * `#` = geometria BASE — a regra NORMATIVA de FORMATO §9 (contexto `anim`) e de
 * `format/src/expr/ast.ts`, emendada pelo arquiteto no fim da onda 1 (Pedido 3 do T07). Não é
 * mais desvio. O PowerPoint só grava `ppt_*` sem `#` nas SAÍDAS (194 efeitos nos 3 jogos), que
 * partem de onde o objeto está: a saída Bounce encadeia `ppt_y` → `ppt_y+0.333`, depois
 * `ppt_y` → `ppt_y-0.111` → `ppt_y` (quiques a partir do chão) e um `ppt_x` → `ppt_x` que só
 * mantém o deslocamento. Para OUTRO canal na mesma fórmula (`ppt_y+ppt_h`), vale a base. Como o
 * parser descarta o `#`, o núcleo distingue as formas no TEXTO antes de compilar. `false` (o
 * texto ANTERIOR do formato, `#ppt_x ≡ ppt_x`) fica só como gancho de calibração; os testes do
 * Bounce de saída falham de propósito com ele.
 */
const BARE_PPT_IS_CURRENT = true;

interface BehaviorEntry {
  readonly b: Behavior;
  readonly order: number;
  readonly channel: Channel | null;
  readonly motion: MotionPath | null;
  /** Valor fixo de `rand()` nas fórmulas deste comportamento (determinístico). */
  readonly random: number;
}

interface Track {
  readonly group: string;
  readonly key: TargetKey;
  readonly object: ObjectId;
  readonly effect: Effect;
  readonly offset: Ms;
  readonly D: Ms;
  /** Comportamento com repetição/duração indefinida: sem remapeamento no nível do efeito. */
  readonly infinite: boolean;
  readonly period: Ms;
  readonly reps: number;
  readonly total: Ms;
  readonly speed: number;
  readonly behaviors: readonly BehaviorEntry[];
  readonly cmds: readonly BehaviorEntry[];
}

/** Um alvo e as trilhas que o animam (na ordem de compilação). */
interface KeyTracks {
  readonly key: TargetKey;
  readonly object: ObjectId;
  readonly initialHidden: boolean;
  readonly tracks: readonly Track[];
}

/** Estado JÁ ASSENTADO de um alvo (nenhuma trilha disparada dele muda mais). */
interface KeyMemo {
  /** Instante a partir do qual todas as trilhas disparadas do alvo estão no fim. */
  readonly settleAt: Ms;
  /** Estado ANTES de `hiddenObjects` (nunca entregue: a saída é uma cópia). */
  readonly visual: SampledVisual;
  /** Caixa base usada (conferida a cada reaproveitamento); null = o estado não depende dela. */
  readonly rect: Rect | null;
}

interface Internal {
  /** Alvos na ordem de `CompiledTimeline.targets`. */
  readonly keys: readonly KeyTracks[];
  /** Trilhas com `cmd` (os comandos não dependem da memória dos alvos). */
  readonly cmdTracks: readonly Track[];
  /** Gatilhos (`started` + `priority`) e palco da memória atual; outro valor a esvazia. */
  memoSig: string;
  readonly memo: Map<TargetKey, KeyMemo>;
}

const INTERNALS = new WeakMap<CompiledTimeline, Internal>();

interface TextInfo {
  readonly paragraphs: number;
  readonly letters: readonly TextUnit[];
  readonly words: readonly TextUnit[];
  /** Deslocamento global (em UTF-16) do início de cada parágrafo, contando 1 por quebra de parágrafo. */
  readonly paraOffset: readonly number[];
}

function textInfo(slide: Slide, object: ObjectId): TextInfo {
  const found = findObject(slide.objects, object);
  const o = found?.object;
  const paragraphs: readonly Paragraph[] = o && o.kind === 'shape' && o.text ? o.text.paragraphs : [];
  const paraOffset: number[] = [];
  let acc = 0;
  for (const p of paragraphs) {
    paraOffset.push(acc);
    acc += p.runs.reduce((s, r) => s + r.text.length, 0) + 1;
  }
  return {
    paragraphs: paragraphs.length,
    letters: iterationUnits(paragraphs, 'letter'),
    words: iterationUnits(paragraphs, 'word'),
    paraOffset,
  };
}

/** Valor numérico de um `AnimValue` sem expressão (para validação). */
function isExprString(v: AnimValue | undefined): v is string {
  return typeof v === 'string';
}

/** Geometrias fictícias para validar fórmulas na compilação (duas, para não recusar por divisão por zero). */
const DUMMY_BASES = [
  { x: 0.5, y: 0.5, w: 0.25, h: 0.25 },
  { x: 0.31, y: 0.67, w: 0.13, h: 0.21 },
];

/** Objeto de uma chave de alvo (`<objectId>#…`). */
function objectOfKey(key: TargetKey): ObjectId {
  const i = key.indexOf('#');
  return i < 0 ? key : key.slice(0, i);
}

type Geo = { x: number; y: number; w: number; h: number };

/**
 * Valor ATUAL do canal do próprio comportamento (para `ppt_*` sem `#`); os outros canais da
 * fórmula usam a base.
 */
interface Current {
  readonly channel: Channel;
  readonly value: number;
}

/** Nome interno de `ppt_<c>` SEM `#` (o parser descarta o `#`, então o nome é trocado antes). */
const CURRENT_PREFIX = 'cur_';
/** `ppt_x/y/w/h` sem `#` antes (nem letra/dígito/`_`/`$`): o valor atual. */
const BARE_PPT_RE = /(^|[^#\w$])ppt_([xywh])\b/g;

function formulaContext(base: Geo, dollar: number, random: number, current?: Current): EvalContext {
  return {
    get: (n) => {
      if (n === '$') return dollar;
      if (n.startsWith(CURRENT_PREFIX)) {
        const c = n.slice(CURRENT_PREFIX.length + 4) as 'x' | 'y' | 'w' | 'h';
        return current && current.channel === c ? current.value : base[c];
      }
      return n === 'ppt_x'
        ? base.x
        : n === 'ppt_y'
          ? base.y
          : n === 'ppt_w'
            ? base.w
            : n === 'ppt_h'
              ? base.h
              : undefined;
    },
    random: () => random,
  };
}

const formulaCache = new Map<string, CompiledExpr>();
function formula(src: string): CompiledExpr {
  let c = formulaCache.get(src);
  if (!c) {
    c = compileExpr(BARE_PPT_IS_CURRENT ? src.replace(BARE_PPT_RE, `$1${CURRENT_PREFIX}ppt_$2`) : src);
    if (formulaCache.size > 4096) formulaCache.clear();
    formulaCache.set(src, c);
  }
  return c;
}

function evalNumber(src: string, base: Geo, dollar: number, random: number, current?: Current): number {
  const v = formula(src).evaluate(formulaContext(base, dollar, random, current));
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return Number.NaN;
}

/** Expressões numéricas de um comportamento (para validar na compilação). */
function numericExprs(b: Behavior): string[] {
  const out: string[] = [];
  if (b.type === 'set' && isExprString(b.to)) out.push(b.to);
  if (b.type === 'anim') {
    for (const v of [b.from, b.to, b.by]) if (isExprString(v)) out.push(v);
    for (const k of b.keyframes ?? []) {
      if (isExprString(k.value)) out.push(k.value);
      if (k.fmla) out.push(k.fmla);
    }
  }
  return out;
}

/**
 * Compila a timeline do slide. `parts(obj)` = contagens de partes de texto medidas pelo
 * renderer; `null` = calcular pelo texto do slide (`iterationUnits`), o que basta em Node.
 * F8 (S1, gancho): `opts.allow(effect)` falso = o efeito fica de fora (nenhuma trilha, não conta no fim do grupo) —
 * o jogo passa o filtro por preferência de `effect-filter.ts#effectAllowed` (F8.07; hoje deixa todos). Ausente = todos.
 */
export function compileTimeline(
  slide: Slide,
  parts: TextPartCounts,
  opts: { allow?: (effect: Effect) => boolean } = {},
): CompiledTimeline {
  const tl = slide.timeline;
  const warnings = new Set<string>();
  const tracks: Track[] = [];
  const firstClass = new Map<TargetKey, EffectClass>();
  const keyObject = new Map<TargetKey, ObjectId>();
  const targets: TargetKey[] = [];
  const infos = new Map<ObjectId, TextInfo>();
  let order = 0;
  let hasInfinite = false;

  const info = (obj: ObjectId): TextInfo => {
    let i = infos.get(obj);
    if (!i) {
      i = textInfo(slide, obj);
      infos.set(obj, i);
    }
    return i;
  };

  const addKey = (key: TargetKey, cls: EffectClass): void => {
    if (!keyObject.has(key)) {
      keyObject.set(key, objectOfKey(key));
      targets.push(key);
    }
    if (!firstClass.has(key)) firstClass.set(key, cls);
  };

  const compileBehavior = (b: Behavior, effectRef: string): BehaviorEntry | null => {
    const entryOrder = order++;
    const random = createRng(`${slide.id}|${effectRef}|${entryOrder}`).next();
    if (b.type === 'unsupported') {
      warnings.add(`comportamento não suportado ignorado: ${b.element} (${b.reason})`);
      return null;
    }
    let channel: Channel | null = null;
    if (b.type === 'set' || b.type === 'anim') {
      channel = ATTR_CHANNEL[b.attr] ?? null;
      if (!channel) {
        warnings.add(`atributo de animação não suportado ignorado: ${b.attr}`);
        return null;
      }
      if (b.type === 'anim' && b.valueType === 'clr') {
        warnings.add(`animação de cor ignorada: ${b.attr}`);
        return null;
      }
      if (channel !== 'vis') {
        for (const src of numericExprs(b)) {
          let error = '';
          const ok = DUMMY_BASES.some((base) => {
            try {
              if (Number.isFinite(evalNumber(src, base, 0.5, random))) return true;
              error = 'resultado não numérico';
            } catch (e) {
              error = e instanceof Error ? e.message : String(e);
            }
            return false;
          });
          if (!ok) {
            warnings.add(`fórmula de animação inválida ignorada: "${src}" (${error})`);
            return null;
          }
        }
      }
    }
    let motion: MotionPath | null = null;
    if (b.type === 'animMotion') {
      try {
        motion = parseMotionPath(b.path);
      } catch (e) {
        warnings.add(`caminho de movimento inválido ignorado: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }
    }
    return { b, order: entryOrder, channel, motion, random };
  };

  /** Chaves do alvo de um efeito/comportamento, na ordem da iteração. */
  const targetKeys = (target: EffectTarget, iterate: Effect['iterate']): TargetKey[] => {
    const obj = target.object;
    if (target.background) return [`${obj}#bg`];
    const ti = info(obj);
    const counted = parts(obj);
    const range = target.paragraphs;
    const chars = target.chars;
    const inChars = (u: TextUnit): boolean => {
      if (!chars) return true;
      const g = (ti.paraOffset[u.paragraph] ?? 0) + u.start;
      return g >= chars[0] && g < chars[1];
    };
    const inRange = (u: TextUnit): boolean => !range || (u.paragraph >= range[0] && u.paragraph <= range[1]);
    if (iterate && iterate.type !== 'element') {
      const type = iterate.type;
      const units = type === 'letter' ? ti.letters : ti.words;
      const tag = type === 'letter' ? 'l' : 'w';
      let idx: number[];
      if (!range && !chars && counted) {
        const n = type === 'letter' ? counted.letters : counted.words;
        idx = Array.from({ length: Math.max(0, n) }, (_, i) => i);
      } else idx = units.flatMap((u, i) => (inRange(u) && inChars(u) ? [i] : []));
      if (idx.length) return idx.map((i) => `${obj}#${tag}${i}`);
      // sem texto: o efeito vale para o objeto inteiro (como no PowerPoint)
    }
    if (range) {
      const n = counted?.paragraphs ?? ti.paragraphs;
      const out: TargetKey[] = [];
      for (let i = range[0]; i <= range[1] && i < n; i++) out.push(`${obj}#p${i}`);
      if (out.length) return out;
    }
    if (chars) {
      const out = ti.letters.flatMap((u, i) => (inChars(u) ? [`${obj}#l${i}`] : []));
      if (out.length) return out;
    }
    return [obj];
  };

  const compileGroup = (g: EffectGroup, groupKey: string, trigger: 'auto' | 'click'): CompiledGroup => {
    let end = 0;
    for (const effect of g.effects) {
      if (opts.allow && !opts.allow(effect)) continue;
      const obj = effect.target.object;
      const effectRef = `${groupKey}|${effect.id ?? order}`;
      const entries = effect.behaviors.map((b) => ({ b, e: compileBehavior(b, effectRef) }));
      const D = effectNaturalDuration(effect.behaviors);
      const infinite = effect.behaviors.some((b) => b.repeat === 'indefinite' || b.dur === 'indefinite');
      const effReps = effect.repeat === 'indefinite' ? Number.POSITIVE_INFINITY : Math.max(0, effect.repeat ?? 1);
      const period = D * (effect.autoReverse ? 2 : 1);
      const total = infinite ? Number.POSITIVE_INFINITY : period === 0 ? 0 : period * effReps;
      const speed = effect.speed !== undefined && effect.speed > 0 ? effect.speed : 1;
      if (effect.repeat === 'indefinite' || infinite) hasInfinite = true;

      // comportamentos do próprio alvo × com alvo explícito diferente
      const own: BehaviorEntry[] = [];
      const cmds: BehaviorEntry[] = [];
      const foreign: { target: EffectTarget; entry: BehaviorEntry }[] = [];
      for (const { b, e } of entries) {
        if (!e) continue;
        if (b.type === 'cmd') cmds.push(e);
        else if (
          b.target &&
          (b.target.object !== obj ||
            b.target.background !== effect.target.background ||
            JSON.stringify(b.target.paragraphs) !== JSON.stringify(effect.target.paragraphs))
        )
          foreign.push({ target: b.target, entry: e });
        else own.push(e);
      }

      const keys = targetKeys(effect.target, effect.iterate);
      // só letras/palavras são escalonadas (parágrafos e fundo partem juntos)
      const iterating =
        effect.iterate !== undefined && effect.iterate.type !== 'element' && /#[lw]\d+$/.test(keys[0] ?? '');
      let interval = 0;
      if (iterating && effect.iterate) {
        const iv = effect.iterate.interval;
        interval = 'ms' in iv ? iv.ms : iv.fraction * D;
      }
      const n = keys.length;
      const mk = (key: TargetKey, offset: Ms, behaviors: BehaviorEntry[], withCmds: boolean): void => {
        addKey(key, effect.class);
        tracks.push({
          group: groupKey,
          key,
          object: objectOfKey(key),
          effect,
          offset,
          D,
          infinite,
          period,
          reps: effReps,
          total,
          speed,
          behaviors,
          cmds: withCmds ? cmds : [],
        });
      };
      keys.forEach((key, i) => {
        const pos = iterating && effect.iterate?.backwards ? n - 1 - i : i;
        mk(key, iterating ? pos * interval : 0, own, i === 0);
      });
      // `animBg`: o fundo acompanha só a ITERAÇÃO por letra/palavra (como `expandTracks` do
      // protótipo). Num build por parágrafo o PowerPoint grava o fundo num efeito próprio
      // (alvo `<p:bg/>` → `target.background`); repetir aqui faria o fundo piscar a cada parágrafo.
      if (iterating && tl?.build?.[obj]?.animBg && !effect.target.background) mk(`${obj}#bg`, 0, own, false);
      for (const f of foreign) for (const key of targetKeys(f.target, undefined)) mk(key, 0, [f.entry], false);

      if (effect.repeat !== 'indefinite') {
        const lastOffset = iterating ? Math.max(0, n - 1) * interval : 0;
        end = Math.max(end, effect.delay + lastOffset + (D * effReps * (effect.autoReverse ? 2 : 1)) / speed);
      }
    }
    return { key: groupKey, trigger, end };
  };

  const main = (tl?.main ?? []).map((g, i) => compileGroup(g, `main:${i}`, g.trigger));
  const interactive = (tl?.interactive ?? []).map((q, s) => ({
    trigger: q.trigger,
    restart: q.restart ?? 'whenNotActive',
    groups: q.groups.map((g, i) => compileGroup(g, `int:${s}:${i}`, 'click')),
  }));

  let autoEnd = 0;
  for (let i = 0; i < main.length && (main[i] as CompiledGroup).trigger === 'auto'; i++)
    autoEnd += (main[i] as CompiledGroup).end;

  const byKey = new Map<TargetKey, Track[]>();
  for (const tr of tracks) {
    const list = byKey.get(tr.key);
    if (list) list.push(tr);
    else byKey.set(tr.key, [tr]);
  }

  const compiled: CompiledTimeline = {
    autoEnd,
    hasInfinite,
    clickGroups: main.filter((g) => g.trigger === 'click').length,
    targets,
    main,
    interactive,
    warnings: [...warnings],
  };
  INTERNALS.set(compiled, {
    keys: targets.map((key) => ({
      key,
      object: keyObject.get(key) ?? key,
      initialHidden: firstClass.get(key) === 'entr',
      tracks: byKey.get(key) ?? [],
    })),
    cmdTracks: tracks.filter((tr) => tr.cmds.length > 0),
    memoSig: '',
    memo: new Map(),
  });
  return compiled;
}

// ---------------------------------------------------------------------------
// Amostragem
// ---------------------------------------------------------------------------

interface NumContribution {
  readonly prio: number;
  readonly order: number;
  readonly apply: (under: number) => number;
}

interface VisContribution {
  readonly prio: number;
  readonly order: number;
  readonly visible: boolean;
}

/** Canais numéricos: `mx`/`my` = deslocamento do MOVIMENTO em frações do slide (base 0), à parte de `x`/`y`. */
type NumChannel = 'x' | 'y' | 'w' | 'h' | 'rot' | 'opacity' | 'sx' | 'sy' | 'mx' | 'my';

interface KeyAccum {
  num: Partial<Record<NumChannel, NumContribution[]>>;
  vis: VisContribution | null;
  filterOpacity: number;
  clip: { prio: number; order: number; value: string } | null;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Progresso no FIM do intervalo ativo (para `fill` hold/freeze), conforme repetições. */
function endProgress(reps: number, autoReverse: boolean): number {
  if (!Number.isFinite(reps)) return autoReverse ? 0 : 1;
  const frac = reps - Math.floor(reps);
  if (frac === 0) return autoReverse ? 0 : 1;
  const x = frac * (autoReverse ? 2 : 1);
  return autoReverse && x > 1 ? 2 - x : Math.min(1, x);
}

/** O efeito já passou do fim do intervalo ativo (repetições inclusive) no tempo `tau` do efeito. */
function effectEnded(tr: Track, tau: Ms): boolean {
  return !tr.infinite && tau >= tr.total;
}

/** Tempo local do efeito depois de repetição/ida-e-volta/accel/decel/tmFilter; null = removido. */
function effectLocalTime(tr: Track, tau: Ms): Ms | null {
  const e = tr.effect;
  if (tr.infinite || tr.D <= 0) return tau;
  let x: number;
  if (tau < tr.total) {
    x = tau % tr.period;
    if (e.autoReverse && x > tr.D) x = tr.period - x;
  } else {
    if ((e.fill ?? 'hold') === 'remove') return null;
    x = endProgress(tr.reps, !!e.autoReverse) * tr.D;
  }
  const curved = e.accel !== undefined || e.decel !== undefined || e.tmFilter !== undefined;
  return curved ? behaviorProgress(clamp01(x / tr.D), e) * tr.D : x;
}

function visValue(v: AnimValue | undefined): boolean {
  if (typeof v === 'boolean') return v;
  return String(v).trim().toLowerCase() !== 'hidden';
}

const FILTER_RE = /^\s*([A-Za-z]+)\s*(?:\(\s*([A-Za-z]+)\s*\))?/;

/**
 * Recorte CSS de um filtro do `animEffect` com progresso `u` (0..1) e a direção.
 *
 * `wipe(lado)`: a borda anda A PARTIR desse lado, para o oposto, nas DUAS direções — na
 * entrada o lado nomeado aparece primeiro; na saída ele some primeiro. O PowerPoint grava o
 * Wipe "Da esquerda" (presetID 22, presetSubtype 8 — o mesmo subtype do Fly In que parte de
 * fora da borda ESQUERDA) como `wipe(left)`, e o padrão "De baixo" (subtype 4) como
 * `wipe(down)`. O mapa do protótipo estava INVERTIDO (o texto "digitava" de trás para frente).
 * Na saída, o único caso dos jogos é o Bounce (26): `wipe(down)` out de 180 ms com accel 0,5
 * no MESMO intervalo e curva da queda `ppt_y` → `ppt_y+ppt_h` — esconder a faixa de BAIXO
 * mantém a borda visível parada no "chão" (o objeto afunda nele); o inverso no tempo
 * esconderia o topo e o objeto seria comido por cima enquanto cai. Esquerda/direita na
 * entrada comprovadas pelos dados (32 `wipe(left)` + subtype 8); cima/baixo e a saída seguem
 * a mesma convenção — a fidelidade (T12) confere.
 * Os outros filtros (aproximações do protótipo) tratam a saída como o inverso no tempo.
 */
function filterClip(filter: string, u: number, out: boolean): string | null {
  const m = FILTER_RE.exec(filter);
  const name = (m?.[1] ?? 'fade').toLowerCase();
  const arg = (m?.[2] ?? '').toLowerCase();
  if (name === 'wipe') {
    // inset(topo direita base esquerda). Entrada: esconde o que AINDA não foi revelado, do
    // lado oposto ao nomeado. Saída: esconde o que já foi apagado, a partir do lado nomeado.
    const k = ((out ? u : 1 - u) * 100).toFixed(3);
    const side = arg === 'left' || arg === 'right' || arg === 'up' ? arg : 'down';
    if (out)
      return side === 'left'
        ? `inset(0% 0% 0% ${k}%)`
        : side === 'right'
          ? `inset(0% ${k}% 0% 0%)`
          : side === 'up'
            ? `inset(${k}% 0% 0% 0%)`
            : `inset(0% 0% ${k}% 0%)`;
    return side === 'left'
      ? `inset(0% ${k}% 0% 0%)`
      : side === 'right'
        ? `inset(0% 0% 0% ${k}%)`
        : side === 'up'
          ? `inset(0% 0% ${k}% 0%)`
          : `inset(${k}% 0% 0% 0%)`;
  }
  const pin = out ? 1 - u : u; // fração visível
  switch (name) {
    case 'circle':
      return `circle(${(pin * 75).toFixed(3)}% at 50% 50%)`;
    case 'box':
      return `inset(${((1 - pin) * 50).toFixed(3)}%)`;
    case 'barn': {
      const h = ((1 - pin) * 50).toFixed(3);
      return arg.includes('vertical') ? `inset(0% ${h}% 0% ${h}%)` : `inset(${h}% 0% ${h}% 0%)`;
    }
    case 'diamond': {
      const d = pin * 100;
      return `polygon(50% ${(50 - d).toFixed(3)}%, ${(50 + d).toFixed(3)}% 50%, 50% ${(50 + d).toFixed(3)}%, ${(50 - d).toFixed(3)}% 50%)`;
    }
    default:
      return null; // fade, dissolve e os não implementados → opacidade
  }
}

/** Assinatura dos gatilhos e do palco (chave da amostra assentada). */
function triggerSignature(triggers: TriggerState, W: number, H: number): string {
  let sig = `${W}x${H}`;
  for (const [k, v] of triggers.started) sig += `|${k}=${v}@${triggers.priority?.get(k) ?? ''}`;
  return sig;
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/** Comandos de mídia em `(prevT, t]`: disparam uma vez, no início do efeito (sem deslocamento de parte). */
function commandsBetween(
  internal: Internal,
  triggers: TriggerState,
  t: Ms,
  prevT: Ms | undefined,
): { target: ObjectId; cmd: string }[] {
  const list: { tf: number; order: number; target: ObjectId; cmd: string }[] = [];
  for (const tr of internal.cmdTracks) {
    const gs = triggers.started.get(tr.group);
    if (gs === undefined) continue;
    for (const be of tr.cmds) {
      if (be.b.type !== 'cmd') continue;
      const tf = gs + tr.effect.delay + be.b.delay / tr.speed;
      if ((prevT === undefined || prevT < tf) && tf <= t)
        list.push({ tf, order: be.order, target: be.b.target?.object ?? tr.effect.target.object, cmd: be.b.cmd });
    }
  }
  list.sort((p, q) => p.tf - q.tf || p.order - q.order);
  return list.map(({ target, cmd }) => ({ target, cmd }));
}

/**
 * Estado em `t` ms. `geometry(key)` devolve a caixa BASE do alvo em pt do palco
 * (o renderer fornece; para letras, medida no DOM). `prevT` = instante da amostra
 * anterior (para disparar `cmd` uma única vez; ausente = todos os comandos até `t`).
 * Nunca lança: fórmula que falha nesta amostra é ignorada (contribuição omitida).
 *
 * Economia: um alvo cujas trilhas disparadas já terminaram todas (sem repetição infinita) não
 * muda mais — o estado dele é reaproveitado enquanto os gatilhos (`started`/`priority`), o
 * palco e a caixa base dele (`geometry`, conferida a cada quadro) forem os mesmos. Vale para a
 * timeline assentada (o slide esperando o toque) e para as letras já escritas de um typewriter.
 * `hiddenObjects` é aplicado sempre; a amostra devolvida é nova a cada chamada.
 */
export function sampleTimeline(
  tl: CompiledTimeline,
  t: Ms,
  triggers: TriggerState,
  geometry: (key: TargetKey) => Rect,
  stage: { w: number; h: number },
  prevT?: Ms,
  opts: SampleOptions = {},
): TimelineSample {
  const internal = INTERNALS.get(tl);
  if (!internal) return { visuals: new Map(), commands: [] };
  const commands = commandsBetween(internal, triggers, t, prevT);
  const sig = triggerSignature(triggers, stage.w, stage.h);
  if (internal.memoSig !== sig) {
    internal.memo.clear();
    internal.memoSig = sig;
  }
  const memo = internal.memo;
  const hidden = opts.hiddenObjects;
  const visuals = new Map<TargetKey, SampledVisual>();
  for (const kt of internal.keys) {
    const m = memo.get(kt.key);
    let v: SampledVisual;
    if (m && t >= m.settleAt && (m.rect === null || sameRect(geometry(kt.key), m.rect))) v = { ...m.visual };
    else {
      const s = sampleKey(kt, t, triggers, geometry, stage);
      v = s.visual;
      if (t >= s.settleAt) memo.set(kt.key, { settleAt: s.settleAt, visual: { ...v }, rect: s.rect });
    }
    if (hidden?.(kt.object)) v.visible = false;
    visuals.set(kt.key, v);
  }
  return { visuals, commands };
}

/** Caixa base de um alvo, lida uma vez por amostra (e guardada para conferir a memória). */
interface BaseBox {
  rect: Rect | null;
  geo: Geo | null;
}

/** Amostra UM alvo: compõe as contribuições das trilhas dele (sanduíche) e diz quando ele assenta. */
function sampleKey(
  kt: KeyTracks,
  t: Ms,
  triggers: TriggerState,
  geometry: (key: TargetKey) => Rect,
  stage: { w: number; h: number },
): { visual: SampledVisual; settleAt: Ms; rect: Rect | null } {
  const W = stage.w;
  const H = stage.h;
  const box: BaseBox = { rect: null, geo: null };
  const baseOf = (): Geo => {
    if (!box.geo) {
      const r = geometry(kt.key);
      box.rect = r;
      box.geo = { x: (r.x + r.w / 2) / W, y: (r.y + r.h / 2) / H, w: r.w / W, h: r.h / H };
    }
    return box.geo;
  };
  const a: KeyAccum = { num: {}, vis: null, filterOpacity: 1, clip: null };
  let settleAt = 0;
  for (const tr of kt.tracks) {
    const gs = triggers.started.get(tr.group);
    if (gs === undefined) continue;
    const begin = gs + tr.effect.delay + tr.offset;
    const end = tr.infinite ? Number.POSITIVE_INFINITY : begin + tr.total / tr.speed;
    if (end > settleAt) settleAt = end;
    if (t < begin) continue;
    // prioridade do sanduíche: o MESMO início, mas na escala de `priority` (natural, sem o
    // deslocamento de `complete`)
    const prioBegin = (triggers.priority?.get(tr.group) ?? gs) + tr.effect.delay + tr.offset;
    const tau = (t - begin) * tr.speed;
    const local = effectLocalTime(tr, tau);
    if (local === null) continue;
    const ended = effectEnded(tr, tau);
    for (const be of tr.behaviors) {
      try {
        sampleBehavior(be, tr, local, ended, prioBegin, a, baseOf, W, H);
      } catch {
        // fórmula que falha neste instante: contribuição omitida (nunca derruba o quadro)
      }
    }
  }

  const visible: boolean | null = a.vis ? a.vis.visible : kt.initialHidden ? false : null;
  let tx = 0;
  let ty = 0;
  let sx = fold(a.num.sx, 1);
  let sy = fold(a.num.sy, 1);
  if (a.num.x || a.num.y || a.num.w || a.num.h) {
    const base = baseOf();
    tx = (fold(a.num.x, base.x) - base.x) * W;
    ty = (fold(a.num.y, base.y) - base.y) * H;
    if (a.num.w) sx *= base.w > 0 ? fold(a.num.w, base.w) / base.w : 1;
    if (a.num.h) sy *= base.h > 0 ? fold(a.num.h, base.h) / base.h : 1;
  }
  // movimento: deslocamento por cima de ppt_x/ppt_y
  if (a.num.mx) tx += fold(a.num.mx, 0) * W;
  if (a.num.my) ty += fold(a.num.my, 0) * H;
  return {
    visual: {
      tx,
      ty,
      sx,
      sy,
      rot: fold(a.num.rot, 0),
      opacity: clamp01(fold(a.num.opacity, 1) * a.filterOpacity),
      visible,
      clip: a.clip?.value ?? null,
    },
    settleAt,
    rect: box.rect,
  };
}

/** Aplica as contribuições da MENOR para a MAIOR prioridade (sanduíche) sobre `base`. */
function fold(list: NumContribution[] | undefined, base: number): number {
  if (!list?.length) return base;
  if (list.length > 1) list.sort((p, q) => p.prio - q.prio || p.order - q.order);
  let v = base;
  for (const c of list) {
    let next: number;
    try {
      next = c.apply(v);
    } catch {
      continue; // fórmula que falha neste instante: contribuição omitida
    }
    if (Number.isFinite(next)) v = next;
  }
  return v;
}

function pushNum(a: KeyAccum, ch: NumChannel, c: NumContribution): void {
  const list = a.num[ch];
  if (list) list.push(c);
  else a.num[ch] = [c];
}

function setVis(a: KeyAccum, c: VisContribution): void {
  if (!a.vis || c.prio > a.vis.prio || (c.prio === a.vis.prio && c.order >= a.vis.order)) a.vis = c;
}

/** Contribuição de um comportamento no tempo LOCAL do efeito (`ended`: o efeito já terminou). */
function sampleBehavior(
  be: BehaviorEntry,
  tr: Track,
  local: Ms,
  ended: boolean,
  prioBegin: Ms,
  a: KeyAccum,
  baseOf: () => Geo,
  W: number,
  H: number,
): void {
  const b = be.b;
  const lt = local - b.delay;
  if (lt < 0) return;
  const bd = b.dur === 'indefinite' ? Number.POSITIVE_INFINITY : Math.max(0, b.dur);
  const reps = b.repeat === 'indefinite' ? Number.POSITIVE_INFINITY : Math.max(0, b.repeat ?? 1);
  const per = bd * (b.autoReverse ? 2 : 1);
  const activeDur = per === 0 || reps === 0 ? 0 : per * reps;
  let p: number;
  let active: boolean;
  if (lt < activeDur) {
    active = true;
    if (!Number.isFinite(per)) p = 0;
    else {
      const x = lt % per;
      p = x / bd;
      if (b.autoReverse && x > bd) p = (per - x) / bd;
    }
  } else {
    active = false;
    // `fill` ausente: congelado até o fim do efeito (BEHAVIOR_FILL_DEFAULT)
    const fill = b.fill ?? (BEHAVIOR_FILL_DEFAULT === 'untilEffectEnd' && !ended ? 'freeze' : 'remove');
    if (fill === 'remove') return;
    p = endProgress(reps, !!b.autoReverse);
  }
  const u = behaviorProgress(clamp01(p), b);
  const prio = prioBegin + b.delay / tr.speed;
  const order = be.order;

  switch (b.type) {
    case 'set':
    case 'anim': {
      const ch = be.channel;
      if (!ch) return;
      if (ch === 'vis') {
        let v: AnimValue | undefined;
        if (b.type === 'set') v = b.to;
        else if (b.keyframes?.length) {
          const kfs = b.keyframes;
          let i = 0;
          while (i < kfs.length - 1 && (kfs[i + 1] as Keyframe).t <= u) i++;
          v = (kfs[i] as Keyframe).value;
        } else v = u >= 1 || b.from === undefined ? b.to : b.from;
        if (v !== undefined) setVis(a, { prio, order, visible: visValue(v) });
        return;
      }
      const base = baseOf();
      const random = be.random;
      // fórmulas avaliadas na dobra do canal: `ppt_*` sem `#` lê o valor de baixo (`under`)
      pushNum(a, ch, { prio, order, apply: (under) => numericValue(b, ch, u, base, random, under) });
      return;
    }
    case 'animEffect': {
      if (!active) return; // terminado: o `set` de visibilidade decide o estado final
      const out = b.transition === 'out';
      const clip = filterClip(b.filter, u, out);
      if (clip === null) a.filterOpacity *= clamp01(out ? 1 - u : u);
      else if (!a.clip || prio > a.clip.prio || (prio === a.clip.prio && order >= a.clip.order))
        a.clip = { prio, order, value: clip };
      return;
    }
    case 'animMotion': {
      if (!be.motion) return;
      const pt = motionPointAt(be.motion, u, W, H, b.rotateAngle ?? 0);
      // canal próprio: o caminho mais recente SUBSTITUI (SMIL `animateMotion`); `sum` soma
      const sum = b.additive === 'sum';
      pushNum(a, 'mx', { prio, order, apply: sum ? (under) => under + pt.x : () => pt.x });
      pushNum(a, 'my', { prio, order, apply: sum ? (under) => under + pt.y : () => pt.y });
      return;
    }
    case 'animScale': {
      for (let i = 0; i < 2; i++) {
        const ch: NumChannel = i === 0 ? 'sx' : 'sy';
        if (b.by) {
          const by = b.by[i] as number;
          pushNum(a, ch, { prio, order, apply: (under) => under * (1 + (by - 1) * u) });
        } else if (b.to) {
          const to = b.to[i] as number;
          const from = b.from ? (b.from[i] as number) : null;
          pushNum(a, ch, { prio, order, apply: (under) => (from ?? under) + (to - (from ?? under)) * u });
        } else if (b.from) {
          const from = b.from[i] as number;
          pushNum(a, ch, { prio, order, apply: () => from });
        }
      }
      return;
    }
    case 'animRot': {
      if (b.by !== undefined) {
        const by = b.by;
        pushNum(a, 'rot', { prio, order, apply: (under) => under + by * u });
      } else if (b.to !== undefined) {
        const to = b.to;
        const from = b.from ?? null;
        pushNum(a, 'rot', { prio, order, apply: (under) => (from ?? under) + (to - (from ?? under)) * u });
      } else if (b.from !== undefined) {
        const from = b.from;
        pushNum(a, 'rot', { prio, order, apply: () => from });
      }
      return;
    }
    default:
      return;
  }
}

/**
 * Valor de um `set`/`anim` NUMÉRICO sobre o valor de baixo (`under`), já composto
 * (`additive`). Expressões: `#ppt_*` = base, `ppt_*` sem `#` = `under` no próprio canal
 * (`BARE_PPT_IS_CURRENT`), `$` = progresso `u` (fora de `fmla`). NaN = sem contribuição.
 */
function numericValue(
  b: SetBehavior | AnimBehavior,
  ch: Channel,
  u: number,
  base: Geo,
  random: number,
  under: number,
): number {
  const current: Current = { channel: ch, value: under };
  const num = (v: AnimValue | undefined, dollar: number): number => {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string') return evalNumber(v, base, dollar, random, current);
    return Number.NaN;
  };
  const baseValue =
    ch === 'x' ? base.x : ch === 'y' ? base.y : ch === 'w' ? base.w : ch === 'h' ? base.h : ch === 'opacity' ? 1 : 0;
  const composed = (v: number): number =>
    b.additive === 'sum'
      ? under + (v - baseValue)
      : b.additive === 'mult'
        ? baseValue !== 0
          ? (under * v) / baseValue
          : under
        : v;
  if (b.type === 'set') return composed(num(b.to, u));
  if (b.keyframes?.length)
    return composed(keyframeValue(b.keyframes, u, (expr, dollar) => num(expr, dollar), b.calc === 'discrete'));
  if (b.to !== undefined) {
    const to = num(b.to, u);
    const from = b.from !== undefined ? num(b.from, u) : null;
    if (!Number.isFinite(to) || (from !== null && !Number.isFinite(from))) return Number.NaN;
    if (b.calc === 'discrete') return composed(u < 1 && from !== null ? from : to);
    if (from !== null) return composed(from + (to - from) * u);
    return under + (to - under) * u;
  }
  if (b.by !== undefined) {
    const by = num(b.by, u);
    if (!Number.isFinite(by)) return Number.NaN;
    if (b.from !== undefined) return composed(num(b.from, u) + by * u);
    return under + by * u;
  }
  if (b.from !== undefined) return composed(num(b.from, u));
  return Number.NaN;
}

// ---------------------------------------------------------------------------
// Relógio do slide: passos de `afterMs`, grupos encadeados, toque, sequências interativas
// ---------------------------------------------------------------------------

export interface SlideClockUpdate {
  /** Grupos disparados desde a última chamada (chaves de `TriggerState.started`). */
  started: string[];
  /** O auto-avanço terminou: o slide sai para `resolveSequential(next)` (só uma vez). */
  exit: boolean;
}

/**
 * Relógio PURO de um slide. Tempo `t` = ms desde o FIM da transição de entrada (o jogo
 * congela `t` durante a pausa). Regras (FORMATO §5.1, §7.4):
 * - o 1º grupo `auto` começa em 0; um grupo `auto` seguinte começa quando o anterior termina;
 * - `afterMs` em PASSOS: cada passo termina no que vier por último — `afterMs` desde o início
 *   do passo ou o fim dos efeitos do passo (repetição infinita não conta); então dispara o
 *   próximo grupo `click` pendente (novo passo) ou, sem pendentes, sai (`exit`). Sem
 *   `afterMs`, grupos `click` nunca disparam (modo quiosque) e o slide não sai sozinho;
 * - toque (`tapAnywhere`/`confirm`): o 1º toque com a timeline automática em andamento a
 *   COMPLETA (`'completed'`); com tudo completo devolve `'actions'` (rodar `tapActions`).
 *   O toque nunca dispara grupos `click`;
 * - clique genérico FORA do quiosque (`onClick`, apresentação comum — W19, PPTX-01): `clickStep` dispara o próximo
 *   grupo `click` pendente (um passo novo), completando o que ainda roda; sem pendentes, o clique é do avanço;
 * - clique num gatilho de sequência interativa dispara o próximo grupo dela (`restart`:
 *   `whenNotActive` recomeça depois do último grupo se ele já terminou; `always` recomeça
 *   mesmo com ele rodando; `never` acaba).
 */
export interface SlideClock {
  readonly triggers: TriggerState;
  /** O slide já saiu pelo auto-avanço. */
  readonly exited: boolean;
  /** Avança o relógio até `t`. */
  update(t: Ms): SlideClockUpdate;
  /** Grupos da sequência principal já disparados terminaram em `t` (infinitos não contam). */
  isComplete(t: Ms): boolean;
  /**
   * Completa na hora (estado final) os grupos já disparados e os `auto` encadeados: o estado
   * visual em `t` passa a ser o do fim natural (a prioridade do sanduíche fica a natural, em
   * `triggers.priority`; grupos disparados depois ficam acima dos completados).
   */
  complete(t: Ms): void;
  /** Pipeline do toque: completa, ou pede as `tapActions`. */
  tap(t: Ms): 'completed' | 'actions';
  /**
   * W19 (PPTX-01): clique genérico FORA do quiosque (`Advance.onClick` com `player.kiosk` desligado — a apresentação
   * comum do PowerPoint, "Ao clicar com o mouse"): dispara o próximo grupo `click` pendente da sequência principal
   * como um passo novo (os `auto` encadeados depois dele vêm junto; com `afterMs`, a espera do passo conta deste
   * clique). O que ainda roda é COMPLETADO antes (o clique do PowerPoint leva o efeito em andamento ao fim e começa o
   * próximo). `false` = nenhum grupo `click` pendente (ou o slide já saiu): o clique é do AVANÇO do slide.
   */
  clickStep(t: Ms): boolean;
  /** Clique no gatilho de uma sequência interativa; `false` se nada disparou. */
  triggerInteractive(trigger: ObjectId, t: Ms): boolean;
  /**
   * Comandos de mídia (`cmd`) devidos até `t`, cada um UMA vez por disparo do grupo
   * (recomeçar uma sequência interativa dispara de novo). Os que ficaram no trecho PULADO por
   * `complete`/`tap` disparam na hora (o fim de uma ação "tocar" é a mídia tocando). É a
   * forma exata para o jogo; `TimelineSample.commands` (janela `(prevT, t]`) serve a usos
   * sem relógio.
   */
  commands(t: Ms): { target: ObjectId; cmd: string }[];
}

export function createSlideClock(tl: CompiledTimeline, advance: Pick<Advance, 'afterMs'> = {}): SlideClock {
  const started = new Map<string, Ms>();
  /** `TriggerState.priority`: início natural de cada grupo (`complete` não mexe aqui). */
  const priority = new Map<string, Ms>();
  /**
   * Quanto a escala de prioridade está à frente do relógio. Cada `complete` a empurra para que
   * o que disparar DEPOIS do toque fique acima de tudo o que foi completado (no tempo efetivo,
   * os grupos completados já terminaram).
   */
  let prioShift = 0;
  const main = tl.main;
  const afterMs = advance.afterMs;
  const seqNext = tl.interactive.map(() => 0);
  let mainNext = 0;
  let stepStart = 0;
  let stepGroups: number[] = [];
  let exited = false;
  const report: string[] = [];
  /** Disparo atual de cada grupo (muda a cada trigger; `complete` não muda). */
  const instance = new Map<string, number>();
  const fired = new Map<string, { instance: number; done: Set<number> }>();
  let instanceSeq = 0;
  const setStart = (key: string, at: Ms): void => {
    started.set(key, at);
    priority.set(key, at + prioShift);
    instance.set(key, ++instanceSeq);
  };
  const cmdsByGroup = new Map<string, { tr: Track; be: BehaviorEntry }[]>();
  for (const tr of INTERNALS.get(tl)?.cmdTracks ?? [])
    for (const be of tr.cmds) {
      const list = cmdsByGroup.get(tr.group) ?? [];
      list.push({ tr, be });
      cmdsByGroup.set(tr.group, list);
    }

  const startMain = (i: number, at: Ms): void => {
    for (let k = i; k < main.length; k++) {
      const g = main[k] as CompiledGroup;
      if (k > i && g.trigger !== 'auto') break;
      const s =
        k === i ? at : (started.get((main[k - 1] as CompiledGroup).key) as Ms) + (main[k - 1] as CompiledGroup).end;
      setStart(g.key, s);
      report.push(g.key);
      stepGroups.push(k);
      mainNext = k + 1;
    }
  };
  const groupEnd = (i: number): Ms => {
    const g = main[i] as CompiledGroup;
    return (started.get(g.key) ?? 0) + g.end;
  };
  const stepEnd = (): Ms => {
    let e = stepStart + (afterMs ?? 0);
    for (const i of stepGroups) e = Math.max(e, groupEnd(i));
    return e;
  };
  if (main[0]?.trigger === 'auto') startMain(0, 0);

  const isComplete = (t: Ms): boolean => {
    for (let i = 0; i < mainNext; i++) if (started.has((main[i] as CompiledGroup).key) && groupEnd(i) > t) return false;
    return true;
  };
  const complete = (t: Ms): void => {
    // `started` de cada grupo inacabado vai para `t − fim` (estado final já em `t`); a
    // prioridade fica a natural, então a ordem do sanduíche entre eles não muda
    let top = t + prioShift;
    for (let i = 0; i < mainNext; i++) {
      const g = main[i] as CompiledGroup;
      const s = started.get(g.key);
      if (s === undefined || s + g.end <= t) continue;
      started.set(g.key, t - g.end);
      top = Math.max(top, (priority.get(g.key) ?? s) + g.end);
    }
    prioShift = top - t;
  };

  return {
    triggers: { started, priority },
    get exited() {
      return exited;
    },
    update(t) {
      let exit = false;
      if (afterMs !== undefined && !exited) {
        for (let guard = 0; guard < 10_000 && t >= stepEnd(); guard++) {
          if (mainNext < main.length) {
            const at = stepEnd();
            stepStart = at;
            stepGroups = [];
            startMain(mainNext, at);
          } else {
            exited = true;
            exit = true;
            break;
          }
        }
      }
      return { started: report.splice(0), exit };
    },
    isComplete,
    complete,
    tap(t) {
      if (isComplete(t)) return 'actions';
      complete(t);
      return 'completed';
    },
    clickStep(t) {
      if (exited || mainNext >= main.length) return false;
      if (!isComplete(t)) complete(t);
      stepStart = t;
      stepGroups = [];
      startMain(mainNext, t);
      return true;
    },
    triggerInteractive(trigger, t) {
      const s = tl.interactive.findIndex((q) => q.trigger === trigger);
      const seq = tl.interactive[s];
      if (!seq || seq.groups.length === 0) return false;
      let k = seqNext[s] as number;
      if (k >= seq.groups.length) {
        if (seq.restart === 'never') return false;
        const last = seq.groups[seq.groups.length - 1] as CompiledGroup;
        const ls = started.get(last.key);
        if (seq.restart === 'whenNotActive' && ls !== undefined && ls + last.end > t) return false;
        for (const g of seq.groups) {
          started.delete(g.key);
          priority.delete(g.key);
        }
        k = 0;
      }
      const g = seq.groups[k] as CompiledGroup;
      setStart(g.key, t);
      report.push(g.key);
      seqNext[s] = k + 1;
      return true;
    },
    commands(t) {
      const out: { tf: number; order: number; target: ObjectId; cmd: string }[] = [];
      for (const [key, list] of cmdsByGroup) {
        const gs = started.get(key);
        const inst = instance.get(key);
        if (gs === undefined || inst === undefined) continue;
        let f = fired.get(key);
        if (!f || f.instance !== inst) {
          f = { instance: inst, done: new Set() };
          fired.set(key, f);
        }
        for (const { tr, be } of list) {
          if (be.b.type !== 'cmd' || f.done.has(be.order)) continue;
          const tf = gs + tr.effect.delay + be.b.delay / tr.speed;
          if (tf > t) continue;
          f.done.add(be.order);
          out.push({ tf, order: be.order, target: be.b.target?.object ?? tr.effect.target.object, cmd: be.b.cmd });
        }
      }
      out.sort((p, q) => p.tf - q.tf || p.order - q.order);
      return out.map(({ target, cmd }) => ({ target, cmd }));
    },
  };
}

// ---------------------------------------------------------------------------
// Referências implementadas (o resto da timeline DEVE usar estas funções)
// ---------------------------------------------------------------------------

/** Curva SMIL de aceleração/desaceleração (progresso 0..1 → 0..1). Implementada: é a referência. */
export function smilEase(p: number, accel = 0, decel = 0): number {
  if (!accel && !decel) return p;
  const r = 1 / (1 - accel / 2 - decel / 2);
  if (p < accel) return (r * p * p) / (2 * accel);
  if (p <= 1 - decel) return r * (p - accel / 2);
  const td = 1 - p;
  return 1 - (r * td * td) / (2 * decel);
}

/** `cTn@tmFilter`: remapeia o progresso por partes lineares (aplicado DEPOIS de `smilEase`). */
export function applyTimeFilter(filter: TimeFilter | undefined, p: number): number {
  if (!filter || filter.length < 2) return p;
  const x = Math.min(1, Math.max(0, p));
  for (let i = 0; i < filter.length - 1; i++) {
    const [t0, v0] = filter[i] as [number, number];
    const [t1, v1] = filter[i + 1] as [number, number];
    if (x <= t1) return t1 === t0 ? v1 : v0 + ((v1 - v0) * (x - t0)) / (t1 - t0);
  }
  return (filter[filter.length - 1] as [number, number])[1];
}

/** Progresso efetivo de um comportamento: p → smilEase(accel, decel) → tmFilter. */
export function behaviorProgress(p: number, b: Pick<Behavior, 'accel' | 'decel' | 'tmFilter'>): number {
  return applyTimeFilter(b.tmFilter, smilEase(p, b.accel ?? 0, b.decel ?? 0));
}

/**
 * Valor de uma lista de quadros-chave no progresso `u` (já com accel/decel/tmFilter), para
 * atributos NUMÉRICOS. Regra normativa (`Keyframe` no formato): no segmento [k_i, k_i+1],
 * v = lerp(value_i, value_i+1, s) e o resultado é `fmla_i(v)` — `$` DENTRO da fórmula é o
 * VALOR interpolado. O último segmento é fechado: em u ≥ t_último, s = 1 com a fórmula do
 * penúltimo quadro (o Bounce termina em `#ppt_y`, não em 1).
 * `evaluate(expr, dollar)` avalia uma expressão (valor em texto ou `fmla`) com `$` = `dollar`;
 * nos VALORES em texto, `$` = progresso `u`.
 */
export function keyframeValue(
  keyframes: readonly Keyframe[],
  u: number,
  evaluate: (expr: string, dollar: number) => number,
  discrete = false,
): number {
  const n = keyframes.length;
  if (n === 0) throw new RangeError('keyframeValue: lista vazia');
  const val = (k: Keyframe): number => {
    if (typeof k.value === 'number') return k.value;
    if (typeof k.value === 'string') return evaluate(k.value, u);
    return k.value ? 1 : 0;
  };
  const apply = (k: Keyframe, v: number): number => (k.fmla ? evaluate(k.fmla, v) : v);
  const first = keyframes[0] as Keyframe;
  if (n === 1) return apply(first, val(first));
  if (discrete) {
    let i = 0;
    while (i < n - 1 && (keyframes[i + 1] as Keyframe).t <= u) i++;
    const k = keyframes[i] as Keyframe;
    return apply(k, val(k));
  }
  let i = 0;
  while (i < n - 2 && (keyframes[i + 1] as Keyframe).t <= u) i++;
  const a = keyframes[i] as Keyframe;
  const b = keyframes[i + 1] as Keyframe;
  const span = b.t - a.t;
  const s = span > 0 ? Math.min(1, Math.max(0, (u - a.t) / span)) : 1;
  const va = val(a);
  return apply(a, va + (val(b) - va) * s);
}

/**
 * Duração NATURAL de um efeito (D do `iterate` com `fraction`): max(delay + dur × repeat ×
 * (autoReverse ? 2 : 1)) dos comportamentos; `repeat` indefinido conta 1, `dur` indefinido 0.
 */
export function effectNaturalDuration(behaviors: readonly Behavior[]): Ms {
  let d = 0;
  for (const b of behaviors) {
    const dur = b.dur === 'indefinite' ? 0 : b.dur;
    const reps = typeof b.repeat === 'number' ? b.repeat : 1;
    d = Math.max(d, b.delay + dur * reps * (b.autoReverse ? 2 : 1));
  }
  return d;
}
