/**
 * `p:timing` → `Timeline` (+ propriedades de mídia por objeto). Implementa `convertTiming`
 * (`timing.ts`). Regras (FORMATO §7; protótipo `pptx2web.py` §timing, validado nos 4.215 efeitos):
 *
 * - O `p:timing` pode vir dentro de `mc:AlternateContent` (recursos `p14`, ex. `p14:bounceEnd`):
 *   resolvido como qualquer outro elemento (2 slides do ep2 — o censo, que fazia `find('p:timing')`,
 *   não os contou).
 * - `mainSeq`: um `EffectGroup` por `p:par` de topo. `trigger: 'auto'` quando a condição tem
 *   `evt="onBegin"` ou atraso numérico sem evento; senão `click` (aviso `anim.clickInKiosk` no
 *   quiosque). `interactiveSeq`: grupos `click` (cada clique no gatilho dispara o próximo).
 * - `Effect.delay` é ABSOLUTO no grupo: soma dos atrasos dos `p:par` aninhados até o efeito
 *   (o PowerPoint já grava "após o anterior" calculado, ex. 9 500 ms). `Behavior.delay` é o atraso
 *   do próprio comportamento (relativo ao efeito).
 * - Efeito = `p:cTn` com `presetClass` ou `nodeType` click/with/afterEffect. Comportamentos: as 7
 *   primitivas; o resto vira `unsupported` (+ aviso). Fórmulas (`tav@fmla`) e valores em texto são
 *   PRESERVADOS como estão (o `$` dentro de `fmla` é o VALOR interpolado — FORMATO §7.2; o
 *   importador não reescreve nada), só conferidos com `checkExpr(…, 'anim')` — também o `to` em
 *   texto de um `p:set` de atributo numérico.
 * - Nada some em silêncio: filhos de `p:cTn` sem campo no formato (`endCondLst` de "repetir até o
 *   próximo clique", `endSync`, `subTnLst`…), em qualquer nível, condição de início por evento,
 *   `accumulate` e atributos que mudam o resultado (`p14:*`, `repeatDur`) avisam `anim.approx`
 *   (com `data.approx`, mantido por compatibilidade); o que não tem conversão nenhuma (comportamento
 *   ou nó desconhecido, `tmFilter` inválido…) avisa `anim.behaviorUnsupported` (códigos do fim da
 *   onda 1, adotados pelo integrador do importador).
 * - Alvo do efeito = alvo do 1º comportamento; comportamentos com outro alvo levam `target`.
 *   Alvo que não está em `spidToObject` → `anim.targetMissing` e o efeito (comportamento,
 *   sequência interativa, nó de mídia ou `bldP`) sai.
 * - `p:audio`/`p:video` (`cMediaNode`) → `MediaTimingInfo` (volume, loop, `numSld`, ocultar
 *   parado, tela cheia), para o módulo de shapes mesclar no `MediaObject`.
 * - W19 (PPTX-04): o "Som" das Opções de Efeito (`p:subTnLst/p:audio` com `p:sndTgt r:embed` — um som do
 *   PACOTE, não um objeto do slide) → comportamento `cmd` `playFrom(0.0)` no objeto de áudio que o
 *   `TimingOptions.effectSound` cria (o orquestrador põe um `media` de áudio fora do palco). Sem o gancho, ou com
 *   o som num formato que o navegador não toca, o `subTnLst` continua avisado.
 *
 * Dono: agente IMPORTER-TIMING.
 */
import {
  KNOWN_ANIM_ATTRS,
  NUMERIC_ANIM_ATTRS,
  RENDERED_ANIM_FILTERS,
  checkExpr,
  type AnimValue,
  type Behavior,
  type BuildInfo,
  type Effect,
  type EffectClass,
  type EffectFill,
  type EffectGroup,
  type EffectTarget,
  type InteractiveSequence,
  type Iterate,
  type JsonObject,
  type Keyframe,
  type ObjectId,
  type SetBehavior,
  type Timeline,
  type WarningCode,
} from '@vnbobo/format';
import type { SlideContext } from '../context.ts';
import { NS, attr, attrBool, child, children, elementsResolved, is, textContent, type XElement } from '../pkg/xml.ts';
import type { EffectSoundHook, MediaTimingInfo, TimingOptions, TimingResult } from './timing.ts';
import {
  animAttrValue,
  nodeStart,
  normalizeMotionPath,
  parseAngle,
  parseAnimVariant,
  parseNumber,
  parsePercent,
  parsePoint,
  parseRepeat,
  parseTime,
  parseTimeFilter,
} from './values.ts';

/** `cMediaNode@vol` ausente: padrão do esquema OOXML (`CT_TLCommonMediaNodeData`, 50 %). */
export const OOXML_MEDIA_VOLUME_DEFAULT = 0.5;

/** Intervalo padrão de `p:iterate` sem `tmAbs`/`tmPct` (o que o PowerPoint oferece: 10 %). */
export const ITERATE_DEFAULT_FRACTION = 0.1;

/**
 * Filtros de `animEffect` que o runtime desenha (`fade` = a própria opacidade); os outros caem em
 * esmaecer — o importador avisa `anim.filterApprox`. Fonte ÚNICA: `RENDERED_ANIM_FILTERS` do
 * formato (Pedido 8 atendido no fim da onda 1; um teste do runtime confere que cada um vira recorte).
 */
export const RUNTIME_ANIM_FILTERS: ReadonlySet<string> = new Set(RENDERED_ANIM_FILTERS);

/**
 * Atributos conhecidos em que um valor TEXTO é expressão (FORMATO §7: "em atributo numérico,
 * string = expressão"): `NUMERIC_ANIM_ATTRS` do formato (todos os `KNOWN_ANIM_ATTRS` menos
 * `style.visibility`, o mesmo corte dos canais do runtime). Usado para conferir o `to` de `p:set`.
 */
const NUMERIC_ATTRS: ReadonlySet<string> = new Set(NUMERIC_ANIM_ATTRS);

/** Filhos de `p:cTn` que o conversor entende, por nível; o resto avisa (aproximado sem ele). */
const CTN_CHILDREN = {
  node: ['stCondLst', 'childTnLst'],
  effect: ['stCondLst', 'childTnLst', 'iterate'],
  behavior: ['stCondLst'],
} as const;

/** O que cada filho de `p:cTn` sem campo no formato faria no PowerPoint (para a mensagem). */
const CTN_CHILD_HINT: Readonly<Record<string, string>> = {
  endCondLst: 'condição de fim, ex. "repetir até o próximo clique"',
  endSync: 'fim sincronizado com os filhos',
  subTnLst: 'nós de tempo secundários',
};

const EFFECT_NODE_TYPES = new Set(['clickEffect', 'withEffect', 'afterEffect']);
const CLASS_BY_PRESET: Readonly<Record<string, EffectClass>> = {
  entr: 'entr',
  exit: 'exit',
  emph: 'emph',
  path: 'path',
  mediacall: 'media',
  verb: 'verb',
};
const START_BY_NODE: Readonly<Record<string, Effect['start']>> = {
  clickEffect: 'click',
  withEffect: 'with',
  afterEffect: 'after',
};
const FILLS: ReadonlySet<string> = new Set<EffectFill>(['hold', 'freeze', 'remove', 'transition']);
const ADDITIVE: Readonly<Record<string, NonNullable<Behavior['additive']>>> = {
  base: 'base',
  sum: 'sum',
  repl: 'replace',
  mult: 'mult',
  none: 'none',
};
const KNOWN_ATTRS: ReadonlySet<string> = new Set(KNOWN_ANIM_ATTRS);

/** Alvo lido do XML (`p:spTgt`), antes de virar `EffectTarget`. */
interface RawTarget {
  spid: number;
  paragraphs?: [number, number];
  chars?: [number, number];
  background?: boolean;
}

/** Aviso adiado até o alvo do efeito ser conhecido (para o relatório apontar o objeto). */
interface PendingWarning {
  code: WarningCode;
  message: string;
  data?: JsonObject;
}

type BehaviorBaseFields = Omit<SetBehavior, 'type' | 'attr' | 'to' | 'target'>;

interface BehaviorOut {
  behavior: Behavior;
  target?: RawTarget;
}

/** Nome qualificado CANÔNICO (prefixo fixo por namespace, não o do documento). */
function qname(el: XElement): string {
  const prefix =
    el.uri === NS.p ? 'p' : el.uri === NS.p14 ? 'p14' : el.uri === NS.p15 ? 'p15' : el.uri === NS.p159 ? 'p159' : '';
  return prefix ? `${prefix}:${el.local}` : el.name;
}

function kids(el: XElement | undefined): XElement[] {
  return el ? elementsResolved(el) : [];
}

function clampUnit(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function sameTarget(a: RawTarget, b: RawTarget): boolean {
  return (
    a.spid === b.spid &&
    a.paragraphs?.[0] === b.paragraphs?.[0] &&
    a.paragraphs?.[1] === b.paragraphs?.[1] &&
    a.chars?.[0] === b.chars?.[0] &&
    a.chars?.[1] === b.chars?.[1] &&
    !!a.background === !!b.background
  );
}

/** `p:tgtEl` → alvo. `undefined` = sem `tgtEl`; `{ error }` = alvo sem suporte (slide, som, gráfico…). */
function readTarget(tgtEl: XElement | undefined): RawTarget | { error: string } | undefined {
  if (!tgtEl) return undefined;
  const sp = child(tgtEl, NS.p, 'spTgt');
  if (!sp) {
    const other = kids(tgtEl)[0];
    return { error: `alvo ${other ? qname(other) : 'vazio'} sem suporte` };
  }
  const spid = parseNumber(attr(sp, 'spid'));
  if (spid === undefined) return { error: 'p:spTgt sem spid' };
  const t: RawTarget = { spid };
  for (const c of kids(sp)) {
    if (is(c, NS.p, 'bg')) t.background = true;
    else if (is(c, NS.p, 'txEl')) {
      const pRg = child(c, NS.p, 'pRg');
      const cRg = child(c, NS.p, 'charRg');
      const rg = pRg ?? cRg;
      const st = parseNumber(attr(rg, 'st'));
      const end = parseNumber(attr(rg, 'end'));
      if (st === undefined || end === undefined) return { error: 'p:txEl sem pRg/charRg válido' };
      // OOXML: st/end INCLUSIVOS nos dois; o formato usa [i, j] em parágrafos e [i, j) em caracteres.
      if (pRg) t.paragraphs = [st, end];
      else t.chars = [st, end + 1];
    } else return { error: `alvo ${qname(c)} (subforma/gráfico) sem suporte` };
  }
  return t;
}

class TimingConverter {
  private readonly media = new Map<ObjectId, MediaTimingInfo>();
  private readonly sctx: SlideContext;
  private readonly spids: ReadonlyMap<number, ObjectId>;
  private readonly effectSound: EffectSoundHook | undefined;

  constructor(sctx: SlideContext, spids: ReadonlyMap<number, ObjectId>, opts: TimingOptions = {}) {
    this.sctx = sctx;
    this.spids = spids;
    this.effectSound = opts.effectSound;
  }

  run(timing: XElement): TimingResult {
    const main: EffectGroup[] = [];
    const interactive: InteractiveSequence[] = [];
    const root = child(child(child(timing, NS.p, 'tnLst'), NS.p, 'par'), NS.p, 'cTn');
    for (const node of kids(child(root, NS.p, 'childTnLst'))) {
      if (is(node, NS.p, 'audio') || is(node, NS.p, 'video')) {
        this.mediaNode(node);
        continue;
      }
      const ctn = child(node, NS.p, 'cTn');
      const nodeType = attr(ctn, 'nodeType');
      if (is(node, NS.p, 'seq') && ctn && nodeType === 'mainSeq') main.push(...this.groups(ctn, 'main'));
      else if (is(node, NS.p, 'seq') && ctn && nodeType === 'interactiveSeq') {
        const seq = this.interactive(ctn);
        if (seq) interactive.push(seq);
      } else
        this.warn('anim.behaviorUnsupported', `nó de tempo ${qname(node)} (${nodeType ?? 'sem nodeType'}) ignorado`, {
          node: qname(node),
          ...(nodeType ? { nodeType } : {}),
        });
    }
    const build = this.build(child(timing, NS.p, 'bldLst'));
    const media = [...this.media.values()];
    if (!main.length && !interactive.length && !build) return { media };
    const timeline: Timeline = {
      main,
      ...(interactive.length ? { interactive } : {}),
      ...(build ? { build } : {}),
    };
    return { timeline, media };
  }

  // ---- avisos --------------------------------------------------------------------------

  private warn(code: WarningCode, message: string, data?: JsonObject, objectId?: ObjectId): void {
    this.sctx.warn(code, message, { ...(objectId ? { objectId } : {}), ...(data ? { data } : {}) });
  }

  private flush(pending: readonly PendingWarning[], objectId?: ObjectId): void {
    for (const w of pending) this.warn(w.code, w.message, w.data, objectId);
  }

  /**
   * Filhos de `p:cTn` sem campo no formato (`endCondLst`, `endSync`, `subTnLst`…) → aviso de
   * aproximação: o nó toca sem eles (nada é descartado em silêncio). Nenhum caso nos 6 originais
   * (efeitos só têm `stCondLst`/`childTnLst`/`iterate`; comportamentos, só `stCondLst`).
   */
  private extraChildren(
    ctn: XElement | undefined,
    level: keyof typeof CTN_CHILDREN,
    what: string,
    pending: PendingWarning[],
    handled: ReadonlySet<XElement> = new Set(),
  ): void {
    const known: readonly string[] = CTN_CHILDREN[level];
    for (const c of kids(ctn)) {
      if (c.uri === NS.p && known.includes(c.local)) continue;
      if (handled.has(c)) continue;
      const hint = c.uri === NS.p ? CTN_CHILD_HINT[c.local] : undefined;
      pending.push({
        code: 'anim.approx',
        message: `${what}: ${qname(c)}${hint ? ` (${hint})` : ''} sem campo no formato (aproximado sem ele)`,
        data: { approx: true, cTn: attr(ctn, 'id') ?? '', element: qname(c) },
      });
    }
  }

  // ---- sequências e grupos -------------------------------------------------------------

  /** Grupos de uma sequência (`mainSeq`/`interactiveSeq`): um por `p:par` de topo. */
  private groups(seqCtn: XElement, kind: 'main' | 'interactive'): EffectGroup[] {
    const out: EffectGroup[] = [];
    for (const par of kids(child(seqCtn, NS.p, 'childTnLst'))) {
      const gctn = child(par, NS.p, 'cTn');
      if (!gctn || !(is(par, NS.p, 'par') || is(par, NS.p, 'seq'))) {
        this.warn('anim.behaviorUnsupported', `nó ${qname(par)} na sequência ignorado`, { node: qname(par) });
        continue;
      }
      let trigger: EffectGroup['trigger'] = 'click';
      let groupDelay = 0;
      for (const cond of children(child(gctn, NS.p, 'stCondLst'), NS.p, 'cond')) {
        const evt = attr(cond, 'evt');
        const delay = parseTime(attr(cond, 'delay'));
        if (kind === 'main' && evt === 'onBegin') {
          trigger = 'auto';
          groupDelay = typeof delay === 'number' ? delay : 0;
        } else if (!evt && typeof delay === 'number') {
          if (kind === 'main') trigger = 'auto';
          groupDelay = delay;
        }
      }
      const pending: PendingWarning[] = [];
      this.extraChildren(gctn, 'node', 'grupo', pending);
      this.flush(pending);
      const effects: Effect[] = [];
      this.collect(gctn, groupDelay, effects);
      if (kind === 'main' && trigger === 'click' && this.sctx.file.pkg.presentation.kiosk)
        this.warn(
          'anim.clickInKiosk',
          `grupo "ao clicar" (${effects.length} efeito(s)) num slide em modo quiosque: dispara só pelos passos do auto-avanço`,
          { group: out.length },
        );
      out.push({ trigger, effects });
    }
    return out;
  }

  /** Percorre `p:par`/`p:seq` aninhados somando atrasos até achar efeitos. */
  private collect(ctn: XElement, t0: number, out: Effect[]): void {
    for (const node of kids(child(ctn, NS.p, 'childTnLst'))) {
      const cc = child(node, NS.p, 'cTn');
      if (!cc || !(is(node, NS.p, 'par') || is(node, NS.p, 'seq'))) {
        this.warn('anim.behaviorUnsupported', `nó ${qname(node)} fora de um efeito ignorado`, { node: qname(node) });
        continue;
      }
      const pending: PendingWarning[] = [];
      const delay = t0 + this.start(cc, pending);
      if (attr(cc, 'presetClass') !== undefined || EFFECT_NODE_TYPES.has(attr(cc, 'nodeType') ?? '')) {
        this.flush(pending);
        const e = this.effect(cc, delay);
        if (e) out.push(e);
      } else {
        this.extraChildren(cc, 'node', `nó de tempo ${qname(node)}`, pending);
        this.flush(pending);
        this.collect(cc, delay, out);
      }
    }
  }

  /** Início de um nó (`stCondLst`): só atraso numérico; evento/indefinido → aviso (aproximado). */
  private start(ctn: XElement | undefined, pending: PendingWarning[]): number {
    const s = nodeStart(ctn);
    if (s.evt || s.indefinite)
      pending.push({
        code: 'anim.approx',
        message: `condição de início ${s.evt ?? 'indefinite'} aproximada por atraso ${s.delay} ms`,
        data: { approx: true, cTn: attr(ctn, 'id') ?? '', evt: s.evt ?? 'indefinite' },
      });
    return s.delay;
  }

  private interactive(ctn: XElement): InteractiveSequence | undefined {
    let spid: number | undefined;
    for (const cond of children(child(ctn, NS.p, 'stCondLst'), NS.p, 'cond')) {
      const sp = child(child(cond, NS.p, 'tgtEl'), NS.p, 'spTgt');
      if (attr(cond, 'evt') === 'onClick' && sp) spid = parseNumber(attr(sp, 'spid'));
    }
    const groups = this.groups(ctn, 'interactive');
    const effects = groups.reduce((n, g) => n + g.effects.length, 0);
    const trigger = spid === undefined ? undefined : this.spids.get(spid);
    if (!trigger) {
      this.warn(
        spid === undefined ? 'anim.behaviorUnsupported' : 'anim.targetMissing',
        spid === undefined
          ? `sequência interativa sem gatilho p:spTgt descartada (${effects} efeito(s))`
          : `sequência interativa com gatilho inexistente (spid ${spid}) descartada (${effects} efeito(s))`,
        { ...(spid !== undefined ? { spid } : {}), effects },
      );
      return undefined;
    }
    const restart = attr(ctn, 'restart');
    return {
      trigger,
      groups,
      ...(restart === 'always' || restart === 'whenNotActive' || restart === 'never' ? { restart } : {}),
    };
  }

  // ---- efeito --------------------------------------------------------------------------

  private effect(cc: XElement, delay: number): Effect | undefined {
    const pending: PendingWarning[] = [];
    const id = parseNumber(attr(cc, 'id'));
    const results: BehaviorOut[] = [];
    for (const b of kids(child(cc, NS.p, 'childTnLst'))) {
      const r = this.behavior(b, pending);
      if (r) results.push(r);
    }
    this.approxAttrs(cc, 'efeito', pending);

    const first = results.find((r) => r.target)?.target;
    const objectId = first ? this.spids.get(first.spid) : undefined;
    if (!first || !objectId) {
      this.extraChildren(cc, 'effect', 'efeito', pending);
      pending.push({
        // Alvo de forma que não existe → `anim.targetMissing`; nenhum alvo de forma (slide, som…) → sem suporte.
        code: first ? 'anim.targetMissing' : 'anim.behaviorUnsupported',
        message: first
          ? `efeito descartado: alvo spid ${first.spid} não existe entre os objetos convertidos`
          : 'efeito descartado: nenhum comportamento com alvo de forma',
        data: { cTn: attr(cc, 'id') ?? '', ...(first ? { spid: first.spid } : {}), dropped: 'effect' },
      });
      this.flush(pending);
      return undefined;
    }
    // W19 (PPTX-04): o som do efeito só depois de saber que o efeito fica (senão sobraria um objeto de áudio mudo)
    const sound = this.effectSounds(cc);
    this.extraChildren(cc, 'effect', 'efeito', pending, sound.handled);
    const behaviors: Behavior[] = [];
    for (const r of results) {
      if (!r.target || sameTarget(r.target, first)) {
        behaviors.push(r.behavior);
        continue;
      }
      const other = this.spids.get(r.target.spid);
      if (!other) {
        pending.push({
          code: 'anim.targetMissing',
          message: `comportamento ${r.behavior.type} descartado: alvo spid ${r.target.spid} inexistente`,
          data: { spid: r.target.spid, dropped: 'behavior' },
        });
        continue;
      }
      behaviors.push({ ...r.behavior, target: toEffectTarget(r.target, other) });
    }
    behaviors.push(...sound.behaviors);

    const presetClass = attr(cc, 'presetClass');
    const presetId = parseNumber(attr(cc, 'presetID'));
    const presetSubtype = parseNumber(attr(cc, 'presetSubtype'));
    const iterate = this.iterate(child(cc, NS.p, 'iterate'), pending);
    const fill = attr(cc, 'fill');
    const speed = parsePercent(attr(cc, 'spd'));
    const effect: Effect = {
      ...(id !== undefined ? { id } : {}),
      target: toEffectTarget(first, objectId),
      class: (presetClass && CLASS_BY_PRESET[presetClass]) || inferClass(behaviors),
      ...(presetId !== undefined ? { presetId } : {}),
      ...(presetSubtype !== undefined ? { presetSubtype } : {}),
      start: START_BY_NODE[attr(cc, 'nodeType') ?? ''] ?? 'with',
      delay: Math.max(0, delay),
      ...this.timingAttrs(cc, pending),
      ...(speed !== undefined && speed !== 1 && speed > 0 ? { speed } : {}),
      ...(fill && fill !== 'hold' && FILLS.has(fill) ? { fill: fill as EffectFill } : {}),
      ...(iterate ? { iterate } : {}),
      behaviors,
    };
    if (presetClass && !CLASS_BY_PRESET[presetClass])
      pending.push({
        code: 'anim.behaviorUnsupported',
        message: `classe de efeito desconhecida "${presetClass}" (usada "${effect.class}")`,
        data: { presetClass },
      });
    this.flush(pending, objectId);
    return effect;
  }

  /**
   * W19 (PPTX-04): `p:subTnLst` do efeito com o "Som" das Opções de Efeito (`p:audio` → `p:cMediaNode` com
   * `p:tgtEl/p:sndTgt r:embed`). Cada som que o gancho aceita vira `cmd playFrom(0.0)` no objeto de áudio dele (com o
   * atraso do nó); `handled` = o `subTnLst` inteiro, quando TODOS os filhos dele viraram som (senão o aviso de
   * aproximação continua, para o que sobrou — "Após a animação", por exemplo).
   */
  private effectSounds(cc: XElement): { behaviors: Behavior[]; handled: ReadonlySet<XElement> } {
    const behaviors: Behavior[] = [];
    const handled = new Set<XElement>();
    const hook = this.effectSound;
    for (const sub of children(cc, NS.p, 'subTnLst')) {
      let all = true;
      for (const node of kids(sub)) {
        const cm = is(node, NS.p, 'audio') ? child(node, NS.p, 'cMediaNode') : undefined;
        const snd = child(child(cm, NS.p, 'tgtEl'), NS.p, 'sndTgt');
        const rId = attr(snd, 'embed', NS.r);
        const object =
          hook && snd && rId ? hook({ rId, name: attr(snd, 'name') ?? '', volume: this.soundVolume(cm) }) : null;
        if (!object) {
          all = false;
          continue;
        }
        const delay = nodeStart(child(cm, NS.p, 'cTn')).delay;
        behaviors.push({
          type: 'cmd',
          cmdType: 'call',
          cmd: 'playFrom(0.0)',
          delay: Math.max(0, delay),
          dur: 1,
          target: { object },
        });
      }
      if (all && kids(sub).length) handled.add(sub);
    }
    return { behaviors, handled };
  }

  /** Volume de um `cMediaNode` (`mute` = 0; ausente = o padrão do esquema). */
  private soundVolume(cm: XElement | undefined): number {
    if (attrBool(cm, 'mute')) return 0;
    return clampUnit(parsePercent(attr(cm, 'vol')) ?? OOXML_MEDIA_VOLUME_DEFAULT);
  }

  private iterate(it: XElement | undefined, pending: PendingWarning[]): Iterate | undefined {
    if (!it) return undefined;
    const t = attr(it, 'type') ?? 'el';
    const type = t === 'lt' ? 'letter' : t === 'wd' ? 'word' : 'element';
    const tmAbs = child(it, NS.p, 'tmAbs');
    const tmPct = child(it, NS.p, 'tmPct');
    let interval: Iterate['interval'];
    if (tmAbs) {
      const ms = parseTime(attr(tmAbs, 'val'));
      interval = { ms: typeof ms === 'number' ? Math.max(0, ms) : 0 };
      if (typeof ms !== 'number')
        pending.push({
          code: 'anim.behaviorUnsupported',
          message: 'iterate tmAbs não numérico (usado 0 ms)',
          data: {},
        });
    } else if (tmPct)
      interval = { fraction: Math.max(0, parsePercent(attr(tmPct, 'val')) ?? ITERATE_DEFAULT_FRACTION) };
    else interval = { fraction: ITERATE_DEFAULT_FRACTION };
    if (t !== 'lt' && t !== 'wd' && t !== 'el')
      pending.push({
        code: 'anim.behaviorUnsupported',
        message: `iterate type="${t}" desconhecido (usado el)`,
        data: {},
      });
    if (type === 'word')
      pending.push({ code: 'anim.iterateWord', message: 'animação por palavra (iterate wd)', data: {} });
    return { type, interval, ...(attrBool(it, 'backwards') ? { backwards: true } : {}) };
  }

  /** Atributos de tempo comuns a efeito e comportamento (`cTn`). */
  private timingAttrs(
    ctn: XElement | undefined,
    pending: PendingWarning[],
  ): Pick<Effect, 'repeat' | 'autoReverse' | 'accel' | 'decel' | 'tmFilter'> {
    const repeat = parseRepeat(attr(ctn, 'repeatCount'));
    const accel = parsePercent(attr(ctn, 'accel'));
    const decel = parsePercent(attr(ctn, 'decel'));
    const tf = attr(ctn, 'tmFilter');
    let tmFilter: [number, number][] | undefined;
    if (tf !== undefined) {
      const r = parseTimeFilter(tf);
      if ('filter' in r) tmFilter = r.filter;
      else
        pending.push({
          code: 'anim.behaviorUnsupported',
          message: `tmFilter inválido ignorado (${r.error}): "${tf}"`,
          data: { cTn: attr(ctn, 'id') ?? '', tmFilter: tf },
        });
    }
    return {
      ...(repeat !== undefined && repeat !== 1
        ? { repeat: repeat === 'indefinite' ? repeat : Math.max(0, repeat) }
        : {}),
      ...(attrBool(ctn, 'autoRev') ? { autoReverse: true } : {}),
      ...(accel ? { accel: clampUnit(accel) } : {}),
      ...(decel ? { decel: clampUnit(decel) } : {}),
      ...(tmFilter ? { tmFilter } : {}),
    };
  }

  /** Atributos sem campo no formato que mudam o resultado → aviso (aproximação). */
  private approxAttrs(el: XElement | undefined, what: string, pending: PendingWarning[]): void {
    if (!el) return;
    for (const a of el.attrs) {
      if (a.uri === NS.p14 || (a.uri === '' && (a.local === 'repeatDur' || (a.local === 'dur' && what === 'efeito'))))
        pending.push({
          code: 'anim.approx',
          message: `${what}: atributo ${a.name}="${a.value}" sem campo no formato (aproximado sem ele)`,
          data: { approx: true, attr: a.name, value: a.value },
        });
    }
  }

  // ---- comportamentos ------------------------------------------------------------------

  private base(cb: XElement | undefined, pending: PendingWarning[]): BehaviorBaseFields {
    const ctn = child(cb, NS.p, 'cTn');
    const delay = this.start(ctn, pending);
    const dur = parseTime(attr(ctn, 'dur'));
    const fill = attr(ctn, 'fill');
    const additive = ADDITIVE[attr(cb, 'additive') ?? ''];
    this.approxAttrs(ctn, 'comportamento', pending);
    this.extraChildren(ctn, 'behavior', 'comportamento', pending);
    if (attr(cb, 'accumulate') === 'always')
      pending.push({
        code: 'anim.approx',
        message: 'comportamento com accumulate="always" (aproximado sem acumular)',
        data: { approx: true },
      });
    return {
      delay,
      dur: dur === 'indefinite' ? dur : Math.max(0, dur ?? 0),
      ...this.timingAttrs(ctn, pending),
      ...(fill && FILLS.has(fill) ? { fill: fill as EffectFill } : {}),
      ...(additive ? { additive } : {}),
    };
  }

  private behavior(b: XElement, pending: PendingWarning[]): BehaviorOut | null {
    if (is(b, NS.p, 'audio') || is(b, NS.p, 'video')) {
      this.mediaNode(b);
      return null;
    }
    const element = qname(b);
    const cb = child(b, NS.p, 'cBhvr');
    const base = this.base(cb, pending);
    const tgt = readTarget(child(cb, NS.p, 'tgtEl'));
    const target = tgt && !('error' in tgt) ? tgt : undefined;
    this.approxAttrs(b, element, pending);
    const unsupported = (reason: string): BehaviorOut => {
      pending.push({
        code: 'anim.behaviorUnsupported',
        message: `${element}: ${reason}`,
        data: { element, reason, cTn: attr(child(cb, NS.p, 'cTn'), 'id') ?? '' },
      });
      return { behavior: { ...base, type: 'unsupported', element, reason }, ...(target ? { target } : {}) };
    };
    const ok = (behavior: Behavior): BehaviorOut => ({ behavior, ...(target ? { target } : {}) });
    if (tgt && 'error' in tgt) return unsupported(tgt.error);
    if (b.uri !== NS.p) return unsupported('comportamento desconhecido');
    const attrName = textContent(children(child(cb, NS.p, 'attrNameLst'), NS.p, 'attrName')[0]).trim();

    switch (b.local) {
      case 'set': {
        if (!attrName) return unsupported('sem attrName');
        const to = parseAnimVariant(child(b, NS.p, 'to'));
        if ('error' in to) return unsupported(to.error);
        // Em atributo numérico, texto = expressão: conferida como no `p:anim` (nunca chega
        // quebrada ao runtime). Nos 6 originais todos os `p:set` são de `style.visibility`.
        if (typeof to.value === 'string' && NUMERIC_ATTRS.has(attrName)) {
          const err = checkExpr(to.value, 'anim');
          if (err) return unsupported(`expressão "${to.value}" inválida (${err})`);
        }
        this.checkAttr(attrName, element, pending);
        return ok({ ...base, type: 'set', attr: attrName, to: to.value });
      }
      case 'anim': {
        if (!attrName) return unsupported('sem attrName');
        const valueType = attr(b, 'valueType');
        const calc = attr(b, 'calcmode');
        if (valueType === 'clr') return unsupported('animação de cor (valueType="clr") sem suporte');
        const numeric = valueType !== 'str';
        const keyframes: Keyframe[] = [];
        const tavs = children(child(b, NS.p, 'tavLst'), NS.p, 'tav');
        for (const [i, tav] of tavs.entries()) {
          const v = parseAnimVariant(child(tav, NS.p, 'val'));
          if ('error' in v) return unsupported(`quadro-chave ${i}: ${v.error}`);
          const tm = parseTime(attr(tav, 'tm'));
          // `tm` ausente/indefinido: tempos distribuídos por igual (SMIL keyTimes ausente).
          const t = typeof tm === 'number' ? tm / 100_000 : tavs.length > 1 ? i / (tavs.length - 1) : 0;
          const fmla = attr(tav, 'fmla');
          keyframes.push({ t: clampUnit(t), value: v.value, ...(fmla ? { fmla } : {}) });
        }
        const values: Partial<Record<'from' | 'to' | 'by', AnimValue>> = {};
        for (const k of ['from', 'to', 'by'] as const) {
          const raw = attr(b, k);
          if (raw !== undefined) values[k] = animAttrValue(raw, valueType);
        }
        if (!keyframes.length && !Object.keys(values).length) return unsupported('sem valores (tavLst/from/to/by)');
        const exprs = numeric
          ? [
              ...keyframes.flatMap((k) => (typeof k.value === 'string' ? [k.value] : [])),
              ...Object.values(values).filter((v): v is string => typeof v === 'string'),
            ]
          : [];
        for (const s of [...exprs, ...keyframes.flatMap((k) => (k.fmla ? [k.fmla] : []))]) {
          const err = checkExpr(s, 'anim');
          if (err) return unsupported(`expressão "${s}" inválida (${err})`);
        }
        this.checkAttr(attrName, element, pending);
        return ok({
          ...base,
          type: 'anim',
          attr: attrName,
          ...(calc === 'lin' || calc === 'discrete' || calc === 'fmla' ? { calc } : {}),
          ...(valueType === 'num' || valueType === 'str' ? { valueType } : {}),
          ...values,
          ...(keyframes.length ? { keyframes } : {}),
        });
      }
      case 'animEffect': {
        const transition = attr(b, 'transition') ?? 'in';
        if (transition !== 'in' && transition !== 'out' && transition !== 'none')
          return unsupported(`transition="${transition}" desconhecida`);
        const filter = attr(b, 'filter') ?? 'fade';
        const prLst = attr(b, 'prLst');
        const kind = (filter.split('(')[0] ?? '').trim();
        if (!RUNTIME_ANIM_FILTERS.has(kind))
          pending.push({
            code: 'anim.filterApprox',
            message: `filtro "${filter}" aproximado por esmaecer`,
            data: { filter },
          });
        if (child(b, NS.p, 'progress'))
          pending.push({
            code: 'anim.approx',
            message: 'animEffect com p:progress (aproximado pelo tempo)',
            data: { approx: true },
          });
        return ok({ ...base, type: 'animEffect', transition, filter, ...(prLst ? { params: prLst } : {}) });
      }
      case 'animMotion': {
        const raw = attr(b, 'path');
        let path: string;
        if (raw !== undefined) {
          const r = normalizeMotionPath(raw);
          if ('error' in r) return unsupported(`caminho inválido (${r.error})`);
          path = r.path;
        } else {
          const from = parsePoint(child(b, NS.p, 'from'));
          const to = parsePoint(child(b, NS.p, 'to'));
          const by = parsePoint(child(b, NS.p, 'by'));
          if (to) path = `M ${from?.[0] ?? 0} ${from?.[1] ?? 0} L ${to[0]} ${to[1]}`;
          else if (by) path = `M 0 0 L ${by[0]} ${by[1]}`;
          else return unsupported('sem caminho (path/from/to/by)');
        }
        const editMode = attr(b, 'pathEditMode');
        const rAng = parseAngle(attr(b, 'rAng'));
        return ok({
          ...base,
          type: 'animMotion',
          path,
          origin: attr(b, 'origin') === 'layout' ? 'layout' : 'parent',
          ...(editMode === 'relative' || editMode === 'fixed' ? { pathEditMode: editMode } : {}),
          ...(rAng ? { rotateAngle: rAng } : {}),
        });
      }
      case 'animScale': {
        const from = parsePoint(child(b, NS.p, 'from'));
        const to = parsePoint(child(b, NS.p, 'to'));
        const by = parsePoint(child(b, NS.p, 'by'));
        if (!from && !to && !by) return unsupported('sem from/to/by');
        const zoom = attr(b, 'zoomContents');
        return ok({
          ...base,
          type: 'animScale',
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          ...(by ? { by } : {}),
          ...(zoom !== undefined ? { zoomContents: attrBool(b, 'zoomContents') } : {}),
        });
      }
      case 'animRot': {
        const from = parseAngle(attr(b, 'from'));
        const to = parseAngle(attr(b, 'to'));
        const by = parseAngle(attr(b, 'by'));
        if (from === undefined && to === undefined && by === undefined) return unsupported('sem from/to/by');
        return ok({
          ...base,
          type: 'animRot',
          ...(from !== undefined ? { from } : {}),
          ...(to !== undefined ? { to } : {}),
          ...(by !== undefined ? { by } : {}),
        });
      }
      case 'cmd': {
        const cmdType = attr(b, 'type') ?? 'call';
        if (cmdType !== 'call' && cmdType !== 'evt' && cmdType !== 'verb')
          return unsupported(`type="${cmdType}" desconhecido`);
        return ok({ ...base, type: 'cmd', cmdType, cmd: attr(b, 'cmd') ?? '' });
      }
      case 'animClr':
        return unsupported('animação de cor sem suporte');
      default:
        return unsupported('comportamento desconhecido');
    }
  }

  private checkAttr(name: string, element: string, pending: PendingWarning[]): void {
    if (!KNOWN_ATTRS.has(name))
      pending.push({
        code: 'anim.attrUnsupported',
        message: `${element} do atributo "${name}" (o runtime não anima)`,
        data: { attr: name },
      });
  }

  // ---- mídia e construção ---------------------------------------------------------------

  /** `p:audio`/`p:video` (`cMediaNode`) → propriedades de mídia do objeto alvo. */
  private mediaNode(el: XElement): void {
    const pending: PendingWarning[] = [];
    const cm = child(el, NS.p, 'cMediaNode');
    const ctn = child(cm, NS.p, 'cTn');
    const sp = child(child(cm, NS.p, 'tgtEl'), NS.p, 'spTgt');
    const spid = parseNumber(attr(sp, 'spid'));
    const object = spid === undefined ? undefined : this.spids.get(spid);
    if (!object) {
      this.warn(
        spid === undefined ? 'anim.behaviorUnsupported' : 'anim.targetMissing',
        spid === undefined
          ? `${qname(el)} sem alvo de forma (som embutido na animação) ignorado`
          : `${qname(el)} com alvo inexistente (spid ${spid}) ignorado`,
        { element: qname(el), ...(spid !== undefined ? { spid } : {}) },
      );
      return;
    }
    const vol = parsePercent(attr(cm, 'vol')) ?? OOXML_MEDIA_VOLUME_DEFAULT;
    const numSld = parseNumber(attr(cm, 'numSld')) ?? 1;
    const repeat = parseRepeat(attr(ctn, 'repeatCount'));
    if (typeof repeat === 'number' && repeat > 1)
      pending.push({
        code: 'anim.approx',
        message: `mídia com repeatCount=${repeat} (o formato só tem loop): toca uma vez`,
        data: { approx: true, repeat },
      });
    const info: MediaTimingInfo = {
      object,
      volume: attrBool(cm, 'mute') ? 0 : clampUnit(vol),
      ...(repeat === 'indefinite' ? { loop: true } : {}),
      ...(numSld > 1 ? { playAcrossSlides: Math.round(numSld) } : {}),
      ...(attrBool(cm, 'showWhenStopped', true) ? {} : { hideWhenStopped: true }),
      ...(attrBool(el, 'fullScrn') ? { fullscreen: true } : {}),
    };
    this.flush(pending, object);
    this.media.set(object, { ...this.media.get(object), ...info });
  }

  /** `p:bldLst` → `Timeline.build` (por objeto). */
  private build(bldLst: XElement | undefined): Record<ObjectId, BuildInfo> | undefined {
    const out: Record<ObjectId, BuildInfo> = {};
    let any = false;
    for (const b of kids(bldLst)) {
      if (!is(b, NS.p, 'bldP')) {
        this.warn('anim.behaviorUnsupported', `${qname(b)} (construção de gráfico/diagrama) ignorado`, {
          element: qname(b),
        });
        continue;
      }
      const spid = parseNumber(attr(b, 'spid'));
      const object = spid === undefined ? undefined : this.spids.get(spid);
      if (!object) {
        this.warn('anim.targetMissing', `p:bldP com alvo inexistente (spid ${spid ?? '?'}) ignorado`, {
          ...(spid !== undefined ? { spid } : {}),
        });
        continue;
      }
      const build = attr(b, 'build');
      const prev = out[object];
      out[object] = {
        animBg: !!prev?.animBg || attrBool(b, 'animBg'),
        ...(build === 'whole' || build === 'p' || build === 'allAtOnce' || build === 'cust'
          ? { build }
          : prev?.build
            ? { build: prev.build }
            : {}),
      };
      any = true;
    }
    return any ? out : undefined;
  }
}

/** Classe para efeitos sem `presetClass` (personalizados), pelos comportamentos. */
function inferClass(behaviors: readonly Behavior[]): EffectClass {
  for (const b of behaviors)
    if (b.type === 'set' && b.attr === 'style.visibility') return b.to === 'hidden' ? 'exit' : 'entr';
  if (behaviors.some((b) => b.type === 'animMotion')) return 'path';
  if (behaviors.length && behaviors.every((b) => b.type === 'cmd')) return 'media';
  return 'emph';
}

function toEffectTarget(t: RawTarget, object: ObjectId): EffectTarget {
  return {
    object,
    ...(t.paragraphs ? { paragraphs: t.paragraphs } : {}),
    ...(t.chars ? { chars: t.chars } : {}),
    ...(t.background ? { background: true } : {}),
  };
}

/** `p:timing` do slide (inclusive dentro de `mc:AlternateContent`), se houver. */
export function findTiming(sld: XElement): XElement | undefined {
  return elementsResolved(sld).find((e) => is(e, NS.p, 'timing'));
}

export function convertTimingImpl(
  sctx: SlideContext,
  spidToObject: ReadonlyMap<number, ObjectId>,
  opts: TimingOptions = {},
): TimingResult {
  const timing = findTiming(sctx.xml);
  if (!timing) return { media: [] };
  return new TimingConverter(sctx, spidToObject, opts).run(timing);
}
