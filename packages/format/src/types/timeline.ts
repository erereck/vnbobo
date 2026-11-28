/**
 * Linha do tempo de animações de um slide, preservando a semântica do PowerPoint.
 *
 * Princípio (validado no protótipo com 4.215 efeitos): o runtime NÃO mapeia presets
 * ("Voar", "Zoom"…). Ele interpreta as 7 PRIMITIVAS que o PowerPoint grava
 * (`set`, `anim`, `animEffect`, `animMotion`, `animScale`, `animRot`, `cmd`).
 * `presetId`/`presetSubtype` ficam só para a interface do editor.
 *
 * TEMPO (normativo)
 * - `Timeline.main` = `mainSeq`: lista de GRUPOS. Cada grupo é um "clique". O primeiro
 *   grupo com `trigger: 'auto'` começa sozinho na entrada do slide (depois da transição).
 * - Grupos `click` esperam um PASSO: no modo quiosque, o toque NÃO dispara grupos `click`;
 *   eles só disparam pelo `Advance.afterMs` (ver `slide.ts`, `Advance`).
 * - `Effect.delay` é ABSOLUTO em relação ao início do grupo: o PowerPoint já grava os
 *   inícios de "Após o anterior" calculados (ex.: 9.500 ms). O runtime só soma.
 * - `Behavior.delay` é relativo ao início do efeito.
 * - Repetição/ida-e-volta/aceleração existem nos dois níveis (efeito e comportamento),
 *   como no XML; o efeito repete o CONJUNTO de comportamentos.
 * - PROGRESSO de um comportamento (por iteração de `repeat`), nesta ordem:
 *     p  = tempo local / dur (0..1; com `autoReverse`, a volta vai de 1 a 0)
 *     p' = smilEase(p, accel, decel)           (curva SMIL)
 *     u  = tmFilter(p')                        (se houver; linear por partes)
 *   `u` é o que interpola `from/to/by` e os quadros-chave. No nível do EFEITO a mesma
 *   ordem remapeia o tempo local do efeito antes de chegar aos comportamentos.
 * - `fill` ausente: comportamento = valor final CONGELADO até o fim do seu EFEITO, e então
 *   removido (volta ao valor de baixo); efeito = `hold` (é o que o PowerPoint grava em todo
 *   `par` de efeito). Emenda do fim da onda 1 (antes: `remove` no fim do próprio comportamento),
 *   pela evidência do Bounce (preset 26): o achatamento `to [1, 0,6]` e a queda da saída, sem
 *   `fill`, precisam valer até o comportamento seguinte do MESMO efeito partir deles.
 *
 * UNIDADES DENTRO DOS COMPORTAMENTOS (iguais às do PowerPoint, para as fórmulas funcionarem):
 * - `ppt_x`, `ppt_y`: CENTRO do alvo em frações da largura/altura do SLIDE.
 * - `ppt_w`, `ppt_h`: tamanho do alvo em frações da largura/altura do slide.
 * - Nas fórmulas e valores de animação, `#ppt_x/y/w/h` = geometria BASE do alvo; `ppt_x/y/w/h`
 *   SEM `#` = valor ATUAL do atributo no próprio canal (o de baixo no sanduíche de animações),
 *   e a base nos outros canais. O PowerPoint só grava `ppt_*` sem `#` nas SAÍDAS (194 efeitos
 *   nos jogos), que partem de onde o objeto está. (Emenda do fim da onda 1; o parser descarta o
 *   `#`, então quem avalia — o núcleo do runtime — distingue os dois antes de compilar.)
 * - `r` / `style.rotation`: graus. `style.opacity`: 0..1.
 * - Caminhos de movimento: frações do slide, relativos à posição original do alvo.
 */
import type { Deg, Fraction, Ms, ObjectId } from './common.ts';

export type EffectClass = 'entr' | 'exit' | 'emph' | 'path' | 'media' | 'verb';

/** `fill` SMIL: o que acontece ao fim — `hold`/`freeze` mantém o valor final; `remove` volta ao base. */
export type EffectFill = 'hold' | 'freeze' | 'remove' | 'transition';

/** Alvo de um efeito: objeto inteiro, faixa de parágrafos/caracteres, ou só o fundo. */
export interface EffectTarget {
  object: ObjectId;
  /** `p:txEl/p:pRg`: parágrafos [início, fim] inclusivos, base 0. */
  paragraphs?: [number, number];
  /** `p:txEl/p:charRg`: caracteres [início, fim) base 0. */
  chars?: [number, number];
  /** Anima só o fundo da forma (`p:bg`). */
  background?: boolean;
}

/**
 * Animação por letra/palavra (typewriter). Regras normativas (o render divide o texto e o
 * runtime calcula os tempos com a MESMA definição — `iterationUnits` do formato):
 * - LETRA = grafema que não é espaço em branco, na ordem do texto, atravessando trechos e
 *   parágrafos; `\n` e `\t` não contam.
 * - PALAVRA = sequência máxima de não-espaços (separadas por espaço, `\t` ou `\n`).
 * - ELEMENTO = o alvo inteiro (uma parte só).
 * - Início da parte i = início do efeito + i × intervalo (`backwards`: ordem inversa).
 * - Intervalo: `{ ms }` absoluto, ou `{ fraction }` × D, onde D = duração NATURAL do efeito
 *   = max(b.delay + b.dur × repeat × (autoReverse ? 2 : 1)) sobre os comportamentos
 *   (`repeat` indefinido conta como 1; `dur` indefinido conta como 0).
 *   Ex.: 28 letras, comportamentos de 250 ms, 10 % → intervalo 25 ms; a última letra começa
 *   em 27 × 25 = 675 ms e termina em 925 ms (é o `delay` que o PowerPoint grava no efeito
 *   seguinte "após o anterior").
 */
export interface Iterate {
  /** `lt` → letter, `wd` → word, `el` → element. */
  type: 'letter' | 'word' | 'element';
  /**
   * Intervalo entre o início de cada parte: em ms absolutos (`tmAbs`) ou em fração da
   * duração natural do efeito (`tmPct`, ex. 0,1 = 10 %).
   */
  interval: { ms: Ms } | { fraction: Fraction };
  backwards?: boolean;
}

/**
 * Valor animado. Em atributos numéricos, STRING = expressão (ex. `"#ppt_x-#ppt_w/2"`).
 * Fora de `Keyframe.fmla`, `$` numa expressão = progresso `u` do comportamento (0..1).
 */
export type AnimValue = number | string | boolean;

/**
 * Quadro-chave (`p:tav`). SEMÂNTICA NORMATIVA (é a do PowerPoint, NÃO a do protótipo):
 * no segmento [k_i, k_i+1], com u = progresso do comportamento (já com accel/decel/tmFilter):
 *   s = (u − t_i) / (t_i+1 − t_i)                    (0..1 dentro do segmento)
 *   v = lerp(value_i, value_i+1, s)                  (`calc: discrete` → v = value_i)
 *   resultado = fmla_i(v) se houver fórmula, senão v
 * ou seja, `$` DENTRO de `fmla` é o VALOR INTERPOLADO `v`, não o progresso. Ex. (Bounce):
 * `{t:0, value:0.5, fmla:"#ppt_y-sin(pi*$)/3"}, {t:1, value:1}` → começa 1/3 do slide ACIMA
 * (sin(π·0,5) = 1) e cai até o repouso (sin(π·1) = 0). Implementação de referência:
 * `keyframeValue` em `@vnbobo/runtime` (`core/timeline.ts`).
 */
export interface Keyframe {
  /** Tempo do quadro-chave em 0..1 da duração. */
  t: Fraction;
  value: AnimValue;
  /** Fórmula opcional (`fmla`) aplicada ao valor interpolado `$` deste segmento. */
  fmla?: string;
}

/**
 * Filtro de tempo `cTn@tmFilter`: pares [tempo, progresso] em 0..1, com tempos
 * estritamente crescentes, começando em [0, x] e terminando em [1, y]. Mapeamento linear por
 * partes do progresso (aplicado depois de accel/decel).
 */
export type TimeFilter = [number, number][];

interface BehaviorBase {
  /** Atraso relativo ao início do efeito (ms). */
  delay: Ms;
  /** Duração (ms) ou `indefinite`. */
  dur: Ms | 'indefinite';
  repeat?: number | 'indefinite';
  autoReverse?: boolean;
  accel?: Fraction;
  decel?: Fraction;
  tmFilter?: TimeFilter;
  /**
   * Ausente = valor final congelado até o fim do EFEITO, e então removido (ver o topo do
   * arquivo; `remove` explícito volta ao valor de baixo no fim do próprio comportamento).
   */
  fill?: EffectFill;
  additive?: 'base' | 'sum' | 'replace' | 'mult' | 'none';
  /** Raro: o comportamento aponta para um alvo diferente do efeito. */
  target?: EffectTarget;
}

/** Atributos animáveis conhecidos (o runtime avisa sobre outros). */
export const KNOWN_ANIM_ATTRS = [
  'ppt_x',
  'ppt_y',
  'ppt_w',
  'ppt_h',
  'r',
  'style.rotation',
  'style.opacity',
  'style.visibility',
] as const;

/**
 * Atributos NUMÉRICOS de `KNOWN_ANIM_ATTRS` (todos menos `style.visibility`): neles um valor
 * TEXTO é expressão (`#ppt_x-#ppt_w/2`, conferida com `checkExpr(…, 'anim')`). Fonte única para o
 * importador (conferência do `to` de `p:set`) e o runtime (canais numéricos × `vis`).
 */
export const NUMERIC_ANIM_ATTRS = [
  'ppt_x',
  'ppt_y',
  'ppt_w',
  'ppt_h',
  'r',
  'style.rotation',
  'style.opacity',
] as const satisfies readonly (typeof KNOWN_ANIM_ATTRS)[number][];

/**
 * Filtros de `animEffect` que o runtime DESENHA (nome antes do parêntese: `wipe(down)` →
 * `wipe`). `fade` é a própria opacidade; `wipe`/`circle`/`box`/`barn`/`diamond` viram recorte
 * (`clip`). Qualquer outro cai em esmaecer — o importador avisa `anim.filterApprox`. Fonte única
 * para o importador (aviso) e o runtime (`filterClip`); um teste do runtime confere que cada um
 * daqui gera recorte.
 */
export const RENDERED_ANIM_FILTERS = ['fade', 'wipe', 'circle', 'box', 'barn', 'diamond'] as const;

/** `p:set`: define um atributo (ex. `style.visibility` → `visible`). */
export interface SetBehavior extends BehaviorBase {
  type: 'set';
  attr: string;
  to: AnimValue;
}

/** `p:anim`: interpola um atributo (from/to/by ou quadros-chave `tavLst`). */
export interface AnimBehavior extends BehaviorBase {
  type: 'anim';
  attr: string;
  calc?: 'lin' | 'discrete' | 'fmla';
  valueType?: 'num' | 'str' | 'clr';
  from?: AnimValue;
  to?: AnimValue;
  by?: AnimValue;
  keyframes?: Keyframe[];
}

/** `p:animEffect`: filtro de transição de entrada/saída (`fade`, `wipe(down)`, `circle(in)`…). */
export interface AnimEffectBehavior extends BehaviorBase {
  type: 'animEffect';
  transition: 'in' | 'out' | 'none';
  filter: string;
  /** `prLst` original, se houver. */
  params?: string;
}

/**
 * `p:animMotion`: caminho em sintaxe SVG (comandos M/L/C/Z), coordenadas em FRAÇÕES do
 * slide, relativo à posição original do alvo. O importador remove só o terminador `E`
 * ISOLADO do PowerPoint — números com expoente (`1.66667E-6`) são preservados.
 */
export interface AnimMotionBehavior extends BehaviorBase {
  type: 'animMotion';
  path: string;
  origin: 'parent' | 'layout';
  pathEditMode?: 'relative' | 'fixed';
  /** `rAng`: rotação do alvo ao longo do caminho (graus). */
  rotateAngle?: Deg;
}

/** `p:animScale`: escala (1 = 100 %), pares [x, y]. */
export interface AnimScaleBehavior extends BehaviorBase {
  type: 'animScale';
  from?: [number, number];
  to?: [number, number];
  by?: [number, number];
  zoomContents?: boolean;
}

/** `p:animRot`: rotação em graus (já convertida de 1/60 000). */
export interface AnimRotBehavior extends BehaviorBase {
  type: 'animRot';
  from?: Deg;
  to?: Deg;
  by?: Deg;
}

/** `p:cmd`: comando de mídia (`playFrom(0.0)`, `togglePause`, `stop`…). */
export interface CmdBehavior extends BehaviorBase {
  type: 'cmd';
  cmdType: 'call' | 'evt' | 'verb';
  cmd: string;
}

/** Comportamento que o importador não soube converter (ex. `animClr`). Ignorado pelo runtime. */
export interface UnsupportedBehavior extends BehaviorBase {
  type: 'unsupported';
  element: string;
  reason: string;
}

export type Behavior =
  | SetBehavior
  | AnimBehavior
  | AnimEffectBehavior
  | AnimMotionBehavior
  | AnimScaleBehavior
  | AnimRotBehavior
  | CmdBehavior
  | UnsupportedBehavior;

export type BehaviorType = Behavior['type'];

export interface Effect {
  /** `cTn id` original (rastreabilidade). */
  id?: number;
  target: EffectTarget;
  class: EffectClass;
  /** Só para a interface ("Zoom Básico", "Voar"…). O runtime ignora. */
  presetId?: number;
  presetSubtype?: number;
  /** Como o usuário configurou no Painel de Animação (só interface; os tempos já estão resolvidos). */
  start: 'with' | 'after' | 'click';
  /** Início ABSOLUTO em ms desde o começo do grupo. */
  delay: Ms;
  repeat?: number | 'indefinite';
  autoReverse?: boolean;
  accel?: Fraction;
  decel?: Fraction;
  tmFilter?: TimeFilter;
  speed?: number;
  /** Ausente = `hold`. */
  fill?: EffectFill;
  iterate?: Iterate;
  behaviors: Behavior[];
  /**
   * F8 (S0 marco 1; F8.07 — o gerador do roteiro e a vitrine emitem): a INTENSIDADE do efeito para as preferências de
   * acessibilidade do jogador — com `PlayerPrefs.reduceShake`/`reduceFlashes`/`reduceMotion` ligada, o runtime PULA o
   * efeito marcado `shake`/`flash`/`motion` (com contador, FORMATO §7.5). Ausente = sempre executa (como antes).
   */
  intensity?: EffectIntensity;
}

/** F8 — a marca de intensidade de um efeito (`Effect.intensity`). */
export type EffectIntensity = 'shake' | 'flash' | 'motion';

export interface EffectGroup {
  /** `auto`: começa sozinho (com/após a entrada do slide). `click`: espera um passo (ver topo). */
  trigger: 'auto' | 'click';
  effects: Effect[];
}

/**
 * Sequência interativa: cada clique no objeto `trigger` dispara o próximo grupo.
 * Regras normativas:
 * - O clique no gatilho NÃO chega ao slide (`evtFilter="cancelBubble"`): não conta como
 *   "tocar em qualquer lugar" nem avança. O `on.click` do próprio objeto, se houver, roda
 *   DEPOIS do passo da sequência. O importador descarta o `ppaction://media` redundante
 *   que o PowerPoint grava junto em objetos de mídia que são gatilho (senão um toque
 *   alternaria a mídia duas vezes).
 * - `restart` (`cTn@restart`): `whenNotActive` (padrão) = depois do último grupo, o próximo
 *   clique recomeça do primeiro; `always` = recomeça mesmo no meio; `never` = acaba.
 */
export interface InteractiveSequence {
  trigger: ObjectId;
  groups: EffectGroup[];
  restart?: 'always' | 'whenNotActive' | 'never';
}

/** `p:bldP` por objeto: animar o fundo junto com o texto, modo de construção. */
export interface BuildInfo {
  animBg?: boolean;
  build?: 'whole' | 'p' | 'allAtOnce' | 'cust';
}

export interface Timeline {
  main: EffectGroup[];
  interactive?: InteractiveSequence[];
  build?: Record<ObjectId, BuildInfo>;
}
