/**
 * Conferências pedidas para a T12 nas "Entradas da onda 2" (PLANO_F0 §3), no nível da DECISOES
 * #19 ("mesma animação no mesmo objeto, no mesmo momento, mesma finalidade"). Tudo sai do que já
 * foi capturado (cache): a timeline EXECUTADA pelo player (traços da sonda), as capturas em
 * repouso e os renders do PowerPoint (`local/renders`, só repouso — sem vídeo, o MEIO de uma
 * animação do PowerPoint não é observável; o veredito diz quando é o caso).
 *
 * Vereditos: `confirmado` (medido, dentro da régua), `aproximado` (mesma finalidade com diferença
 * visível medida ou com parte não verificável), `divergente` (vira tarefa), `sem-ocorrencia`,
 * `nao-verificavel`.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  Behavior,
  Effect,
  ImageObject,
  ImportWarning,
  Project,
  Rect,
  SceneObject,
  ShapeObject,
  Slide,
} from '@vnbobo/format';
import type { CacheEntry } from './cache.ts';
import { SANITY_CONFIG } from './config.ts';
import { projects, type ExpectedEffect, type ExpectedSlide } from './expect.ts';
import {
  bandDiff,
  overlapArea,
  readRgba,
  regionColor,
  regionDiff,
  writeCrop,
  type LowMask,
  type RgbaImage,
} from './pixels.ts';
import type { TimelineProbe, Trace } from './probe-types.ts';
import { parseInset } from './transitions.ts';
import type { FeatureCheck, SlideSanity, TransitionAudit } from './types.ts';

export interface FeatureItem {
  slide: Slide;
  chapter: string;
  index: number;
  exp: ExpectedSlide;
  entry: CacheEntry | null;
  renderPath: string | null;
  sanity?: SlideSanity | undefined;
  /** Avisos do importador deste slide (aproximações conhecidas por objeto). */
  warnings?: readonly ImportWarning[];
}

export interface FeatureContext {
  items: FeatureItem[];
  outDir: string;
  stage: { w: number; h: number };
  audits: TransitionAudit[];
  project: Project;
}

const F = SANITY_CONFIG.features;
const r1 = (v: number): number => Math.round(v * 10) / 10;
const pct = (v: number): string => `${(v * 100).toFixed(0)} %`;

/** Efeitos na ordem de `expectSlide` (principal, depois as sequências interativas). */
export function flatEffects(slide: Slide): Effect[] {
  const out: Effect[] = [];
  for (const g of slide.timeline?.main ?? []) out.push(...g.effects);
  for (const q of slide.timeline?.interactive ?? []) for (const g of q.groups) out.push(...g.effects);
  return out;
}

function findObject(list: readonly SceneObject[], id: string): SceneObject | null {
  for (const o of list) {
    if (o.id === id) return o;
    if (o.kind === 'group') {
      const f = findObject(o.children, id);
      if (f) return f;
    }
  }
  return null;
}

function walkObjects(list: readonly SceneObject[], fn: (o: SceneObject) => void): void {
  for (const o of list) {
    fn(o);
    if (o.kind === 'group') walkObjects(o.children, fn);
  }
}

// ---------------------------------------------------------------------------
// Traços da timeline executada
// ---------------------------------------------------------------------------

interface Window {
  tl: TimelineProbe;
  tr: Trace;
  /** Início e fim (relógio sondado, ms). */
  S: number;
  E: number;
}

/** Janela de um efeito (e de um comportamento dele, opcional) no relógio da sonda. */
function effectWindow(item: FeatureItem, e: ExpectedEffect, b?: Behavior, effect?: Effect): Window | null {
  const tl = item.entry?.tl;
  if (!tl?.ok) return null;
  const tr = tl.traces[e.object];
  const g = tl.groups.find((x) => x.key === e.group);
  if (!tr || !g) return null;
  const speed = effect?.speed && effect.speed > 0 ? effect.speed : 1;
  if (b) {
    const dur = b.dur === 'indefinite' ? 0 : b.dur;
    const S = g.start + e.start + b.delay / speed;
    return { tl, tr, S, E: S + dur / speed };
  }
  return { tl, tr, S: g.start + e.start, E: g.start + Math.min(Number.isFinite(e.end) ? e.end : g.window, g.window) };
}

/** Índices das amostras em [S, E]. */
function indices(times: readonly number[], S: number, E: number): number[] {
  const out: number[] = [];
  times.forEach((t, i) => {
    if (t >= S - 0.5 && t <= E + 0.5) out.push(i);
  });
  return out;
}

// ---------------------------------------------------------------------------
// 1–2. Wipe de entrada e de saída: o lado nomeado aparece (some) primeiro
// ---------------------------------------------------------------------------

const SIDES = ['up', 'right', 'down', 'left'] as const;
/** Lado do `inset(topo direita base esquerda)` que corresponde a cada nome do filtro. */
const INSET_OF: Record<string, number> = { up: 0, right: 1, down: 2, left: 3 };
const OPPOSITE: Record<string, string> = { up: 'down', down: 'up', left: 'right', right: 'left' };

interface WipeObs {
  item: FeatureItem;
  e: ExpectedEffect;
  filter: string;
  side: string;
  dirIn: boolean;
  /** Lado que aparece (entrada) ou some (saída) primeiro, medido. */
  first: string | null;
  /** Varreu do começo ao fim (inset ~100 % → 0 % na entrada; 0 → ~100 % na saída). */
  full: boolean;
}

function observeWipe(item: FeatureItem, e: ExpectedEffect, effect: Effect): WipeObs[] {
  const out: WipeObs[] = [];
  for (const b of effect.behaviors) {
    if (b.type !== 'animEffect' || !/^wipe/i.test(b.filter)) continue;
    const side = (/wipe\((\w+)\)/i.exec(b.filter)?.[1] ?? 'down').toLowerCase();
    const dirIn = b.transition !== 'out';
    const w = effectWindow(item, e, b, effect);
    const obs: WipeObs = { item, e, filter: b.filter, side, dirIn, first: null, full: false };
    if (w) {
      const idx = indices(w.tl.times, w.S, w.E);
      const insets = idx
        .map((i) => parseInset(w.tl.clips[w.tr.clip[i] ?? 0] ?? ''))
        .filter((v): v is [number, number, number, number] => !!v);
      if (insets.length >= 2) {
        const a = insets[0] as [number, number, number, number];
        const z = insets[insets.length - 1] as [number, number, number, number];
        // entrada: o inset que ENCOLHE fica do lado oposto ao que aparece primeiro; saída: o que CRESCE é o que some
        const delta = [0, 1, 2, 3].map((k) =>
          dirIn ? (a[k] as number) - (z[k] as number) : (z[k] as number) - (a[k] as number),
        );
        let k = 0;
        for (let i = 1; i < 4; i++) if ((delta[i] as number) > (delta[k] as number)) k = i;
        if ((delta[k] as number) > 5) {
          const moving = SIDES[k] as string;
          obs.first = dirIn ? (OPPOSITE[moving] as string) : moving;
          obs.full = (delta[k] as number) >= 80;
        }
      }
    }
    out.push(obs);
  }
  return out;
}

/** Lado de onde parte o valor inicial de ppt_x/ppt_y do Voar (`0-#ppt_w/2` = de fora pela esquerda…). */
function flySide(e: Effect): string | null {
  for (const b of e.behaviors) {
    if (b.type !== 'anim' || (b.attr !== 'ppt_x' && b.attr !== 'ppt_y')) continue;
    const v = String(b.keyframes?.[0]?.value ?? b.from ?? '');
    if (/^0-/.test(v)) return b.attr === 'ppt_x' ? 'left' : 'up';
    if (/^1\+/.test(v)) return b.attr === 'ppt_x' ? 'right' : 'down';
  }
  return null;
}

/**
 * Evidência, nos próprios dados, de que o SUBTIPO do preset é o lado de onde o efeito parte
 * (Voar, preset 2: subtipo 1/2/4/8 × lado de fora do slide de onde entra) e de como o Wipe
 * (preset 22) grava o filtro para cada subtipo.
 */
function subtypeEvidence(ctx: FeatureContext): string {
  const SUB: Record<number, string> = { 1: 'up', 2: 'right', 4: 'down', 8: 'left' };
  const fly = new Map<number, { n: number; ok: number }>();
  const wipe = new Map<string, number>();
  for (const item of ctx.items)
    for (const e of flatEffects(item.slide)) {
      if (e.class !== 'entr' || e.presetSubtype === undefined) continue;
      if (e.presetId === 2 && SUB[e.presetSubtype]) {
        const s = fly.get(e.presetSubtype) ?? { n: 0, ok: 0 };
        s.n++;
        if (flySide(e) === SUB[e.presetSubtype]) s.ok++;
        fly.set(e.presetSubtype, s);
      }
      if (e.presetId === 22)
        for (const b of e.behaviors)
          if (b.type === 'animEffect' && /wipe/.test(b.filter)) {
            const k = `subtipo ${e.presetSubtype} → ${b.filter}`;
            wipe.set(k, (wipe.get(k) ?? 0) + 1);
          }
    }
  const flyText = [...fly]
    .sort((a, b) => a[0] - b[0])
    .map(([s, v]) => `subtipo ${s} (${SUB[s]}) parte desse lado em ${v.ok}/${v.n}`)
    .join('; ');
  const wipeText = [...wipe].map(([k, n]) => `${k} ×${n}`).join('; ');
  return `Evidência do PowerPoint: o subtipo do preset é o lado de onde o efeito PARTE (Voar, preset 2: ${flyText || 'sem ocorrência'}). Wipe (preset 22): ${wipeText || 'sem ocorrência'} — o lado nomeado no filtro é o lado do subtipo, de onde o Wipe parte. Lados sem Wipe isolado nos dados ficam por analogia.`;
}

function wipeChecks(ctx: FeatureContext): FeatureCheck[] {
  const entr: WipeObs[] = [];
  const exit: WipeObs[] = [];
  for (const item of ctx.items) {
    const list = flatEffects(item.slide);
    for (const e of item.exp.effects) {
      const effect = list[e.ordinal];
      if (!effect) continue;
      for (const o of observeWipe(item, e, effect)) (o.dirIn ? entr : exit).push(o);
    }
  }
  const make = (id: string, title: string, list: WipeObs[], dirIn: boolean): FeatureCheck => {
    const bySide = new Map<string, { n: number; ok: number; measured: number }>();
    for (const o of list) {
      const s = bySide.get(o.filter) ?? { n: 0, ok: 0, measured: 0 };
      s.n++;
      if (o.first !== null) s.measured++;
      if (o.first === o.side && o.full) s.ok++;
      bySide.set(o.filter, s);
    }
    const measures: Record<string, string | number> = {};
    for (const [f, s] of bySide)
      measures[f] =
        `${s.ok}/${s.n} ${dirIn ? 'aparecem' : 'somem'} pelo lado nomeado${s.measured < s.n ? ` (${s.n - s.measured} sem traço)` : ''}`;
    const missingSides = ['up', 'down', 'left', 'right'].filter((s) => !list.some((o) => o.side === s));
    const allOk = list.length > 0 && list.every((o) => o.first === o.side && o.full);
    const notes: string[] = [
      `Regra do runtime (T07): wipe(lado) = a borda anda A PARTIR do lado nomeado — ${dirIn ? 'na entrada ele APARECE' : 'na saída ele SOME'} primeiro.`,
    ];
    if (dirIn) notes.push(subtypeEvidence(ctx));
    else
      notes.push(
        `Saídas com Wipe: ${[...new Set(list.map((o) => `preset ${o.e.presetId ?? '?'} ${o.filter}`))].join(', ') || 'nenhuma'} (o Bounce de saída, preset 26, é conferido com o "chão" no item Bounce).`,
      );
    if (missingSides.length)
      notes.push(
        `Sem ocorrência: ${missingSides.map((s) => `wipe(${s})`).join(', ')} (nada a conferir neste projeto).`,
      );
    const bad = list.filter((o) => !(o.first === o.side && o.full)).slice(0, 5);
    for (const o of bad)
      notes.push(
        `${o.item.slide.id} ${o.e.object}: ${o.filter} ${dirIn ? 'apareceu' : 'sumiu'} primeiro por ${o.first ?? '?'}${o.full ? '' : ' (varredura incompleta)'}`,
      );
    return {
      id,
      title,
      occurrences: list.map((o) => ({ slideId: o.item.slide.id, objectId: o.e.object, note: o.filter })),
      measures,
      verdict:
        list.length === 0
          ? 'sem-ocorrencia'
          : allOk
            ? 'confirmado'
            : bad.some((o) => o.first !== null)
              ? 'divergente'
              : 'nao-verificavel',
      notes,
    };
  };
  return [
    make('wipe-entrada', 'Wipe de entrada: o lado nomeado aparece primeiro (wipe up/down/left/right)', entr, true),
    make('wipe-saida', 'Wipe de saída: o lado nomeado some primeiro', exit, false),
  ];
}

// ---------------------------------------------------------------------------
// 3. Bounce (entrada e saída)
// ---------------------------------------------------------------------------

interface BounceObs {
  slideId: string;
  objectId: string;
  cls: string;
  landings: number;
  heights: number[];
  dx: number;
  restErr: number | null;
  /** Saída: variação da borda de BAIXO visível durante a queda final (pt). */
  floorDrift: number | null;
  endVisible: boolean | null;
  squash: boolean;
}

function observeBounce(item: FeatureItem, e: ExpectedEffect): BounceObs | null {
  const w = effectWindow(item, e);
  if (!w) return null;
  const { tl, tr } = w;
  const idx = indices(tl.times, w.S, w.E).filter((i) => tr.v[i]);
  if (idx.length < 6) return null;
  const cy = idx.map((i) => tr.cy[i] as number);
  const cx = idx.map((i) => tr.cx[i] as number);
  // aterrissagens = mínimos locais de altura (máximos de cy) com arco antes de altura ≥ bouncePt
  const heights: number[] = [];
  let peak = cy[0] as number; // menor cy (mais alto) desde a última aterrissagem
  for (let k = 1; k < cy.length - 1; k++) {
    const v = cy[k] as number;
    peak = Math.min(peak, v);
    if (v >= (cy[k - 1] as number) && v > (cy[k + 1] as number) && v - peak >= F.bouncePt) {
      heights.push(r1(v - peak));
      peak = v;
    }
  }
  const base = item.exp.byId.get(e.object)?.world;
  const last = idx[idx.length - 1] as number;
  const restErr =
    base && e.cls === 'entr'
      ? r1(Math.hypot((tr.cx[last] as number) - (base.x + base.w / 2), (tr.cy[last] as number) - (base.y + base.h / 2)))
      : null;
  // saída: a queda final com wipe(down) out — a borda de baixo VISÍVEL fica parada no chão
  let floorDrift: number | null = null;
  if (e.cls === 'exit') {
    const effect = flatEffects(item.slide)[e.ordinal];
    const wipe = effect?.behaviors.find(
      (b) => b.type === 'animEffect' && b.transition === 'out' && /wipe/.test(b.filter),
    );
    const ww = wipe ? effectWindow(item, e, wipe, effect) : null;
    if (ww) {
      const ii = indices(tl.times, ww.S, ww.E - 1).filter((i) => tr.v[i]);
      const bottoms = ii.map((i) => {
        const inset = parseInset(tl.clips[tr.clip[i] ?? 0] ?? '');
        const h = tr.h[i] as number;
        return (tr.cy[i] as number) + h / 2 - ((inset?.[2] ?? 0) / 100) * h;
      });
      if (bottoms.length >= 2) floorDrift = r1(Math.max(...bottoms) - Math.min(...bottoms));
    }
  }
  const after = indices(tl.times, w.E + 1, w.E + 400);
  const endVisible = after.length ? !!tr.v[after[0] as number] : null;
  const hs = idx.map((i) => tr.sy[i] as number);
  return {
    slideId: item.slide.id,
    objectId: e.object,
    cls: e.cls,
    landings: heights.length,
    heights,
    dx: r1((cx[cx.length - 1] as number) - (cx[0] as number)),
    restErr,
    floorDrift,
    endVisible,
    squash: Math.min(...hs) < 0.97,
  };
}

function bounceCheck(ctx: FeatureContext): FeatureCheck {
  const obs: BounceObs[] = [];
  const occ: FeatureCheck['occurrences'] = [];
  for (const item of ctx.items)
    for (const e of item.exp.effects) {
      if (e.presetId !== 26 || (e.cls !== 'entr' && e.cls !== 'exit')) continue;
      occ.push({ slideId: item.slide.id, objectId: e.object, note: e.cls === 'entr' ? 'entrada' : 'saída' });
      const o = observeBounce(item, e);
      if (o) obs.push(o);
    }
  const measures: Record<string, string | number> = {};
  const notes: string[] = [];
  let ok = obs.length > 0 && obs.length === occ.length;
  for (const o of obs) {
    const decreasing = o.heights.every((h, i) => i === 0 || h < (o.heights[i - 1] as number));
    const W = ctx.stage.w * 0.25;
    const dxOk = Math.abs(Math.abs(o.dx) - W) <= 0.1 * W;
    const good =
      o.landings >= F.minLandings &&
      decreasing &&
      dxOk &&
      o.squash &&
      (o.cls === 'entr'
        ? (o.restErr ?? 99) <= F.restPt && o.endVisible !== false
        : (o.floorDrift ?? 99) <= F.floorPt && o.endVisible === false);
    ok &&= good;
    measures[`${o.cls === 'entr' ? 'entrada' : 'saída'} ${o.slideId}`] =
      `${o.landings} quiques (${o.heights.join(' → ')} pt), anda ${o.dx} pt, achata ${o.squash ? 'sim' : 'não'}, ${
        o.cls === 'entr'
          ? `termina a ${o.restErr ?? '?'} pt do lugar`
          : `borda de baixo visível varia ${o.floorDrift ?? '?'} pt na queda final, ${o.endVisible === false ? 'some no fim' : 'continua visível'}`
      }`;
    if (!good) notes.push(`${o.slideId} ${o.objectId}: fora da régua (ver medidas)`);
  }
  notes.unshift(
    'Régua: quiques a partir do chão com alturas decrescentes (1/3, 1/9, 1/27, 1/81 do slide no XML), avanço lateral de 1/4 do slide, achatamento em cada pouso; a entrada termina no lugar, a saída afunda no chão (wipe(down) out com a borda de baixo visível parada) e some.',
    'O meio da animação do PowerPoint não é observável sem vídeo (renders só em repouso); a forma vem das fórmulas do XML executadas pelo runtime.',
  );
  return {
    id: 'bounce',
    title: 'Bounce (entrada e saída): quiques a partir do chão, afundando no fim',
    occurrences: occ,
    measures,
    verdict:
      occ.length === 0
        ? 'sem-ocorrencia'
        : obs.length < occ.length
          ? 'nao-verificavel'
          : ok
            ? 'confirmado'
            : 'divergente',
    notes,
  };
}

// ---------------------------------------------------------------------------
// 4. Caminhos de movimento encadeados (o 2º parte do fim do 1º)
// ---------------------------------------------------------------------------

/** Último ponto de um caminho SVG (frações do slide). */
function pathEnd(d: string): { x: number; y: number } | null {
  const nums = (d.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
  if (nums.length < 2) return null;
  return { x: nums[nums.length - 2] as number, y: nums[nums.length - 1] as number };
}
function pathStart(d: string): { x: number; y: number } | null {
  const nums = (d.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
  if (nums.length < 2) return null;
  return { x: nums[0] as number, y: nums[1] as number };
}

function chainCheck(ctx: FeatureContext): FeatureCheck {
  const occ: FeatureCheck['occurrences'] = [];
  const measures: Record<string, string | number> = {};
  const notes: string[] = [];
  let measured = 0;
  let good = 0;
  for (const item of ctx.items) {
    const list = flatEffects(item.slide);
    const byObj = new Map<
      string,
      { e: ExpectedEffect; m: Extract<Behavior, { type: 'animMotion' }>; effect: Effect }[]
    >();
    for (const e of item.exp.effects) {
      const effect = list[e.ordinal];
      const m = effect?.behaviors.find((b): b is Extract<Behavior, { type: 'animMotion' }> => b.type === 'animMotion');
      if (!effect || !m) continue;
      const arr = byObj.get(e.object) ?? [];
      arr.push({ e, m, effect });
      byObj.set(e.object, arr);
    }
    for (const [obj, arr] of byObj) {
      if (arr.length < 2) continue;
      occ.push({ slideId: item.slide.id, objectId: obj, note: `${arr.length} caminhos` });
      const sorted = [...arr].sort((a, b) => a.e.group.localeCompare(b.e.group) || a.e.start - b.e.start);
      const parts: string[] = [];
      let okAll = true;
      let any = false;
      for (let k = 1; k < sorted.length; k++) {
        const p = sorted[k - 1] as (typeof sorted)[number];
        const q = sorted[k] as (typeof sorted)[number];
        const endP = pathEnd(p.m.path);
        const startQ = pathStart(q.m.path);
        const dataGap =
          endP && startQ ? r1(Math.hypot((startQ.x - endP.x) * ctx.stage.w, (startQ.y - endP.y) * ctx.stage.h)) : null;
        const wp = effectWindow(item, p.e, p.m, p.effect);
        const wq = effectWindow(item, q.e, q.m, q.effect);
        let jump: number | null = null;
        let typical: number | null = null;
        if (wp && wq && wp.tl === wq.tl) {
          const { tl, tr } = wp;
          // última amostra do 1º e 1ª amostra do 2º
          const iP = indices(tl.times, wp.S, wp.E).filter((i) => tr.v[i]);
          const iQ = indices(tl.times, wq.S, wq.E).filter((i) => tr.v[i]);
          if (iP.length >= 2 && iQ.length >= 2) {
            any = true;
            const a = iP[iP.length - 1] as number;
            const b = iQ[0] as number;
            jump = r1(
              Math.hypot((tr.cx[b] as number) - (tr.cx[a] as number), (tr.cy[b] as number) - (tr.cy[a] as number)),
            );
            const steps: number[] = [];
            for (const ii of [iP, iQ])
              for (let j = 1; j < ii.length; j++) {
                const u = ii[j - 1] as number;
                const v = ii[j] as number;
                steps.push(
                  Math.hypot((tr.cx[v] as number) - (tr.cx[u] as number), (tr.cy[v] as number) - (tr.cy[u] as number)),
                );
              }
            steps.sort((x, y) => x - y);
            typical = r1(steps[Math.floor(steps.length / 2)] ?? 0);
            if (jump > Math.max(F.chainJumpPt, 3 * (typical ?? 0))) okAll = false;
          }
        }
        parts.push(
          `emenda ${k}: no dado o ${k + 1}º começa a ${dataGap ?? '?'} pt do fim do ${k}º; executado salto ${jump ?? '?'} pt (passo típico ${typical ?? '?'} pt)`,
        );
      }
      // posição final: caminhos relativos à posição ORIGINAL (origin layout) → o fim do último
      const lastQ = sorted[sorted.length - 1] as (typeof sorted)[number];
      const end = pathEnd(lastQ.m.path);
      const wl = effectWindow(item, lastQ.e, lastQ.m, lastQ.effect);
      const base = item.exp.byId.get(obj)?.world;
      if (end && wl && base) {
        const ii = indices(wl.tl.times, wl.E, wl.E + 400).filter((i) => wl.tr.v[i]);
        if (ii.length) {
          const i = ii[0] as number;
          const dx = (wl.tr.cx[i] as number) - (base.x + base.w / 2);
          const dy = (wl.tr.cy[i] as number) - (base.y + base.h / 2);
          const want = { x: end.x * ctx.stage.w, y: end.y * ctx.stage.h };
          const err = r1(Math.hypot(dx - want.x, dy - want.y));
          parts.push(
            `fim (${r1(dx)}, ${r1(dy)}) pt × fim do último caminho (${r1(want.x)}, ${r1(want.y)}) pt: erro ${err} pt`,
          );
          if (err > Math.max(F.chainEndPt, 0.1 * Math.hypot(want.x, want.y))) okAll = false;
        }
      }
      if (any) {
        measured++;
        if (okAll) good++;
      }
      measures[`${item.slide.id} ${obj}`] = parts.join('; ');
    }
  }
  notes.push(
    'Caminhos de movimento são relativos à posição ORIGINAL do objeto (origin layout): o PowerPoint grava o 2º caminho começando no fim do 1º, e o runtime não acumula — a emenda é contínua quando o dado começa onde o anterior terminou.',
    'Régua: sem salto na emenda (≤ max(6 pt, 3× o passo típico da amostragem)) e o objeto termina no fim do último caminho.',
  );
  return {
    id: 'caminhos-encadeados',
    title: 'Objeto com dois caminhos de movimento encadeados (ep2)',
    occurrences: occ,
    measures: { medidos: `${good}/${measured} dentro da régua`, ...measures },
    verdict:
      occ.length === 0
        ? 'sem-ocorrencia'
        : measured === 0
          ? 'nao-verificavel'
          : good === measured
            ? 'confirmado'
            : 'divergente',
    notes,
  };
}

// ---------------------------------------------------------------------------
// 5. Morph com grupos (caso c do T07)
// ---------------------------------------------------------------------------

function morphGroupCheck(ctx: FeatureContext): FeatureCheck {
  const occ: FeatureCheck['occurrences'] = [];
  const ordered = ctx.items;
  let restDiffs: number[] = [];
  for (let k = 1; k < ordered.length; k++) {
    const to = ordered[k] as FeatureItem;
    const from = ordered[k - 1] as FeatureItem;
    if (to.slide.transition?.type !== 'morph' || from.chapter !== to.chapter) continue;
    const groupsFrom = new Map<string, number>();
    walkObjects(from.slide.objects, (o) => {
      if (o.kind === 'group') groupsFrom.set(o.identity ?? o.name, (groupsFrom.get(o.identity ?? o.name) ?? 0) + 1);
    });
    const matched: string[] = [];
    walkObjects(to.slide.objects, (o) => {
      if (o.kind === 'group' && groupsFrom.has(o.identity ?? o.name)) matched.push(o.id);
    });
    if (!matched.length) continue;
    occ.push({
      slideId: to.slide.id,
      note: `${matched.length} grupo(s) com o mesmo nome no slide anterior (${from.slide.id})`,
    });
    const low = to.sanity?.pixels?.diffLow;
    if (low !== undefined) restDiffs.push(low);
  }
  restDiffs = restDiffs.sort((a, b) => a - b);
  const morphAudits = ctx.audits.filter((a) => a.type === 'morph');
  const auditOk = morphAudits.filter((a) => a.ok).length;
  const med = restDiffs.length ? (restDiffs[Math.floor(restDiffs.length / 2)] as number) : null;
  return {
    id: 'morph-grupos',
    title: 'Morph com grupos (caso c: grupo casa pelo conteúdo dos filhos)',
    occurrences: occ,
    measures: {
      'Morph observado no Edge': morphAudits.length
        ? `${auditOk}/${morphAudits.length} amostra(s) igual(is)`
        : 'não observado nesta execução',
      'destino em repouso × PowerPoint (tolerante, mediana)': med === null ? '—' : pct(med),
    },
    verdict: occ.length === 0 ? 'sem-ocorrencia' : 'aproximado',
    notes: [
      'O Morph termina sempre no slide de destino (conferido em repouso contra o render); o par escolhido para cada grupo só muda o caminho INTERMEDIÁRIO, que não é observável sem vídeo do PowerPoint.',
      'DECISOES #19: a finalidade (passar de um slide ao outro "morfando" os objetos iguais) é a mesma; a regra (c) do T07 fica como está.',
    ],
  };
}

// ---------------------------------------------------------------------------
// 6–10. Conferências por PIXEL de uma região (duotom, contornos, texto com textura, 3D)
// ---------------------------------------------------------------------------

interface RegionOcc {
  item: FeatureItem;
  objectId?: string;
  /** Região comparada (pt). */
  box: Rect;
  /** Faixa: só a moldura entre `box` e `inner`. */
  inner?: Rect;
  group: string;
  note?: string;
  /** Limiar de região próprio (texto: a fonte substituta muda o traço — DECISOES #19). */
  regionOk?: number;
  /** Fora do veredito (aproximação conhecida), com o motivo. */
  skip?: string;
}

interface RegionResult extends RegionOcc {
  /** Medida descartada (o motivo). */
  confounded?: string;
  frac: number | null;
  color: ReturnType<typeof regionColor>;
  ok: boolean;
}

function maskOf(entry: CacheEntry | null, stage: { w: number; h: number }): LowMask | null {
  const p = entry?.pixels;
  if (!p) return null;
  const { lowW: w, lowH: h } = SANITY_CONFIG.pixel;
  return {
    w,
    h,
    cells: new Uint8Array(Buffer.from(p.mask, 'base64')),
    cellW: stage.w / w,
    cellH: stage.h / h,
    diff: p.diffLow,
  };
}

class ImageCache {
  private readonly map = new Map<string, Promise<RgbaImage | null>>();
  get(file: string | null): Promise<RgbaImage | null> {
    if (!file) return Promise.resolve(null);
    let p = this.map.get(file);
    if (!p) {
      p = readRgba(file).catch(() => null);
      this.map.set(file, p);
      if (this.map.size > 24) this.map.delete(this.map.keys().next().value as string);
    }
    return p;
  }
}

/** Avisos do importador de 3D não desenhado (extrusão/bisel). */
const KNOWN_3D = new Set(['effect.3d', 'text.3d']);

/** Achados que dizem "o PowerPoint mostra por cima algo que a lógica do jogo esconde aqui". */
const HIDDEN_BY_LOGIC = new Set(['import.hidden', 'render.hiddenByLogic']);

/**
 * Por que a região não serve de evidência (ou `null`): slide de pausa (sobreposição no jogo, sem
 * o fundo) ou objeto oculto pela lógica do jogo POR CIMA da região (o render do PowerPoint o mostra).
 */
function confounder(ctx: FeatureContext, o: RegionOcc): string | null {
  if (o.skip) return o.skip;
  const pauses = new Set((ctx.project.chapters ?? []).map((c) => c.pauseSlide).filter(Boolean));
  if (pauses.has(o.item.slide.id)) return 'slide de pausa (sobreposição)';
  const area = o.box.w * o.box.h;
  const hit = o.item.sanity?.findings.some(
    (f) => HIDDEN_BY_LOGIC.has(f.code) && f.objectId !== o.objectId && f.box && overlapArea(f.box, o.box) >= 0.1 * area,
  );
  return hit ? 'objeto que a lógica do jogo esconde por cima (o PowerPoint mostra)' : null;
}

/** Outro objeto com extrusão/bisel (sp3d, não desenhado) cobre ≥ 10 % da região? */
function nearKnown3D(o: RegionOcc): boolean {
  const area = o.box.w * o.box.h;
  return (o.item.warnings ?? []).some((w) => {
    if (!KNOWN_3D.has(w.code) || !w.objectId || w.objectId === o.objectId) return false;
    const r = o.item.exp.byId.get(w.objectId)?.world;
    return !!r && overlapArea(r, o.box) >= 0.1 * area;
  });
}

async function measureRegions(ctx: FeatureContext, occ: RegionOcc[], images: ImageCache): Promise<RegionResult[]> {
  const out: RegionResult[] = [];
  for (const o of occ) {
    const why = confounder(ctx, o);
    if (why) {
      out.push({ ...o, frac: null, color: null, ok: false, confounded: why });
      continue;
    }
    const mask = maskOf(o.item.entry, ctx.stage);
    const frac = mask ? (o.inner ? bandDiff(mask, o.box, o.inner) : regionDiff(mask, o.box)).frac : null;
    const shot = o.item.entry?.shot ? join(ctx.outDir, o.item.entry.shot) : null;
    const [a, b] = await Promise.all([images.get(shot), images.get(o.item.renderPath)]);
    const color = a && b ? regionColor(a, b, o.box, ctx.stage) : null;
    const ok = frac !== null && frac <= (o.regionOk ?? F.regionOk) && (!color || color.dMean <= F.colorOk);
    // fora da régua por causa de um VIZINHO com extrusão/bisel (o 3D que falta é dele): descartada
    if (!ok && frac !== null && nearKnown3D(o))
      out.push({
        ...o,
        frac: null,
        color: null,
        ok: false,
        confounded: 'vizinho com extrusão/bisel (sp3d): aproximação conhecida effect.3d',
      });
    else out.push({ ...o, frac, color, ok });
  }
  return out;
}

async function regionVerdict(
  ctx: FeatureContext,
  id: string,
  title: string,
  occ: RegionOcc[],
  images: ImageCache,
  notes: string[],
  extra: Record<string, string | number> = {},
): Promise<FeatureCheck> {
  const res = await measureRegions(ctx, occ, images);
  const measured = res.filter((r) => r.frac !== null);
  const measures: Record<string, string | number> = { ...extra };
  const dropped = new Map<string, number>();
  for (const r of res) if (r.confounded) dropped.set(r.confounded, (dropped.get(r.confounded) ?? 0) + 1);
  for (const [why, n] of dropped) measures[`descartadas: ${why}`] = n;
  const groups = [...new Set(res.map((r) => r.group))];
  for (const g of groups) {
    const list = measured.filter((r) => r.group === g);
    const fr = list.map((r) => r.frac as number).sort((x, y) => x - y);
    const dc = list.map((r) => r.color?.dMean ?? 0).sort((x, y) => x - y);
    measures[g] = list.length
      ? `${list.length} medida(s): região diferente mediana ${pct(fr[Math.floor(fr.length / 2)] as number)} (p90 ${pct(fr[Math.floor(fr.length * 0.9)] as number)}); cor média Δ ${dc[Math.floor(dc.length / 2)]} (máx. ${dc[dc.length - 1]}); ${list.filter((r) => r.ok).length} dentro da régua`
      : `${res.filter((r) => r.group === g).length} sem medida (sem captura/render ou descartadas)`;
  }
  // recortes: as piores e uma típica
  const crops: NonNullable<FeatureCheck['crops']> = [];
  const dir = join(ctx.outDir, 'features', id);
  const ranked = [...measured].sort((x, y) => (y.frac as number) - (x.frac as number));
  const pick = [...ranked.slice(0, F.crops - 1), ranked[Math.floor(ranked.length / 2)]].filter(
    (r, i, arr): r is RegionResult => !!r && arr.indexOf(r) === i,
  );
  if (pick.length) mkdirSync(dir, { recursive: true });
  for (const r of pick) {
    const shot = r.item.entry?.shot ? join(ctx.outDir, r.item.entry.shot) : null;
    const [a, b] = await Promise.all([images.get(shot), images.get(r.item.renderPath)]);
    if (!a) continue;
    const base = `${r.item.slide.id}${r.objectId ? `-${r.objectId.split('/').pop()}` : ''}`.replace(
      /[^A-Za-z0-9._-]/g,
      '_',
    );
    const ours = `features/${id}/${base}-vnbobo.png`;
    const ref = `features/${id}/${base}-ppt.png`;
    await writeCrop(a, r.box, ctx.stage, join(ctx.outDir, ours));
    const hasRef = b ? await writeCrop(b, r.box, ctx.stage, join(ctx.outDir, ref)) : false;
    crops.push({
      slideId: r.item.slide.id,
      ours,
      ...(hasRef ? { ref } : {}),
      label: `${r.group}: ${pct(r.frac as number)} diferente${r.color ? `, Δcor ${r.color.dMean}` : ''}`,
    });
  }
  const share = measured.length ? measured.filter((r) => r.ok).length / measured.length : 0;
  const fr = measured.map((r) => r.frac as number).sort((x, y) => x - y);
  const median = fr.length ? (fr[Math.floor(fr.length / 2)] as number) : 1;
  const verdict: FeatureCheck['verdict'] =
    occ.length === 0
      ? 'sem-ocorrencia'
      : measured.length === 0
        ? 'nao-verificavel'
        : share >= F.shareOk
          ? 'confirmado'
          : median <= F.regionApprox
            ? 'aproximado'
            : 'divergente';
  return {
    id,
    title,
    occurrences: occ.map((o) => ({
      slideId: o.item.slide.id,
      ...(o.objectId ? { objectId: o.objectId } : {}),
      ...(o.note ? { note: o.note } : {}),
    })),
    measures: { ...measures, 'dentro da régua': `${measured.filter((r) => r.ok).length}/${measured.length}` },
    verdict,
    notes: [
      `Régua (pixel só como evidência, DECISOES #19): região ≤ ${pct(F.regionOk)} diferente na comparação tolerante 160×90 e cor média com Δ ≤ ${F.colorOk}/255; "confirmado" com ≥ ${pct(F.shareOk)} das ocorrências dentro.`,
      ...notes,
    ],
    crops,
  };
}

const grow = (r: Rect, d: number): Rect => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d });

function hasDuotone(ops: { op: string }[] | undefined): boolean {
  return !!ops?.some((o) => o.op === 'duotone');
}

/** Caixa desenhada (DOM) do objeto, ou a do formato. */
function drawnBox(item: FeatureItem, id: string): Rect | null {
  const p = item.entry?.stat?.objects.find((o) => o.id === id);
  if (p && !p.drawn) return null;
  if (p) return { x: p.rect[0], y: p.rect[1], w: p.rect[2], h: p.rect[3] };
  return item.exp.byId.get(id)?.world ?? null;
}

async function pixelChecks(ctx: FeatureContext): Promise<FeatureCheck[]> {
  const images = new ImageCache();
  const duo: RegionOcc[] = [];
  const compound: RegionOcc[] = [];
  const compoundOther = new Map<string, number>();
  const outline: RegionOcc[] = [];
  const textured: RegionOcc[] = [];
  const cam: RegionOcc[] = [];
  const full: Rect = { x: 0, y: 0, w: ctx.stage.w, h: ctx.stage.h };
  for (const item of ctx.items) {
    const s = item.slide;
    const bg = s.background as { type?: string; image?: { colorOps?: { op: string }[] } } | undefined;
    if (bg?.type === 'image' && hasDuotone(bg.image?.colorOps)) duo.push({ item, box: full, group: 'fundo do slide' });
    walkObjects(s.objects, (o) => {
      const eo = item.exp.byId.get(o.id);
      if (!eo || eo.hidden) return;
      const box = drawnBox(item, o.id);
      if (!box) return;
      if (o.kind === 'image' && hasDuotone(o.image.colorOps)) duo.push({ item, objectId: o.id, box, group: 'imagem' });
      if (o.kind === 'shape' && o.fill.type === 'image' && hasDuotone(o.fill.image.colorOps))
        duo.push({ item, objectId: o.id, box, group: 'forma com imagem' });
      const line = (o as ShapeObject | ImageObject).line;
      if ((o.kind === 'shape' || o.kind === 'image') && line && !eo.camera3d) {
        const cmp = line.compound ?? 'sng';
        // objeto girado: a faixa não é alinhada aos eixos — compara a região inteira (caixa
        // desenhada, já envolvente da rotação, crescida pela largura do contorno)
        const region = (pad: number): Pick<RegionOcc, 'box' | 'inner'> =>
          eo.rotated
            ? { box: grow(box, line.width + 2) }
            : { box: grow(eo.world, pad), inner: grow(eo.world, pad > line.width ? -Math.max(2, line.width) : 0) };
        const how = eo.rotated ? ' (girada: região inteira)' : '';
        if (cmp !== 'sng') {
          if (cmp === 'thickThin' && o.kind === 'image')
            // em imagem a moldura fica inteira por FORA da foto (T08, calibrado no ep1 s703)
            compound.push({ item, objectId: o.id, ...region(line.width), group: `${cmp} em imagem${how}` });
          else compoundOther.set(`${cmp} em ${o.kind}`, (compoundOther.get(`${cmp} em ${o.kind}`) ?? 0) + 1);
        } else if (o.kind === 'image' && line.width >= 1)
          outline.push({
            item,
            objectId: o.id,
            ...region(line.width + 2),
            group: `contorno simples de imagem ≥ 1 pt${how}`,
            note: `${line.width} pt`,
          });
      }
      if (o.kind === 'shape' && o.text?.paragraphs.some((p) => p.runs.some((r) => r.fill?.type === 'image')))
        textured.push({ item, objectId: o.id, box, group: 'texto com textura', regionOk: F.regionApprox });
      const fx = 'effects' in o ? o.effects : undefined;
      const s3d = projects(fx?.scene3d)
        ? fx?.scene3d
        : o.kind === 'shape' && projects(o.text?.scene3d)
          ? o.text?.scene3d
          : undefined;
      const camera = s3d?.camera;
      if (camera) {
        const family = /^perspective/.test(camera)
          ? 'perspectiva'
          : /^isometric/.test(camera)
            ? 'isométrica'
            : /^oblique/.test(camera)
              ? 'oblíqua'
              : 'ortográfica girada';
        // extrusão/bisel (`sp3d`) não é desenhada (effect.3d): a região mede o 3D que falta, não a câmera
        const sp3d = (o.origin?.lost ?? []).some((l) => l.includes('sp3d'));
        cam.push({
          item,
          objectId: o.id,
          box,
          group: `câmera ${family} (${o.kind})`,
          note: camera,
          ...(sp3d ? { skip: 'com extrusão/bisel (sp3d): aproximação conhecida effect.3d' } : {}),
        });
      }
    });
  }
  const camFront = ctx.items.reduce((n, item) => {
    let c = 0;
    walkObjects(item.slide.objects, (o) => {
      const fx = 'effects' in o ? o.effects : undefined;
      if (fx?.scene3d && !projects(fx.scene3d)) c++;
    });
    return n + c;
  }, 0);
  return [
    await regionVerdict(ctx, 'duotone', 'Duotom (cores assadas pelo build) × PowerPoint', duo, images, [
      'Fórmula do duotom conferida por pixel pelo T06 (saturação sem limite antes do HSL→RGB); aqui a conferência é a cor média da região em repouso.',
    ]),
    await regionVerdict(
      ctx,
      'contorno-composto',
      'Contornos compostos (dbl / thickThin / thinThick / tri)',
      compound,
      images,
      [
        'Só thickThin existe nos jogos (molduras de 18 pt em imagens); dbl, thinThick e tri: 0 ocorrências nos 3 jogos — a analogia do render (T08) não tem o que conferir.',
        ...[...compoundOther].map(([k, n]) => `Fora da medida (forma, girado ou 3D): ${k} ×${n}.`),
        'Medida só na FAIXA da moldura (entre a caixa da foto e a caixa crescida pela largura).',
      ],
    ),
    await regionVerdict(
      ctx,
      'contorno-imagem',
      'Contorno simples de imagem (por fora no PowerPoint; centrado no render — F1)',
      outline,
      images,
      [
        'Medida só na faixa da borda. Contorno centrado × por fora desloca a linha meia largura do contorno: mesma finalidade (moldura), diferença de pixel aceita pela DECISOES #19; o ajuste fica como Pedido F1 do render.',
      ],
    ),
    await regionVerdict(
      ctx,
      'texto-textura',
      'Caixa de referência do texto com textura (título do launcher)',
      textured,
      images,
      [
        'Textura do texto esticada na caixa do CORPO de texto (convenção do render). Textura no lugar errado muda a cor MÉDIA dentro das letras (Δcor); o traço da letra muda com a fonte substituta (DECISOES #19), então a região aceita até o limiar de "aproximado". Os recortes mostram as duas.',
      ],
    ),
    await regionVerdict(ctx, 'scene3d', 'Câmera 3D (scene3d) em formas, grupos, imagens e texto', cam, images, [
      `Câmera orthographicFront sem rotação (identidade, nada a projetar): ${camFront} objeto(s), fora da medida.`,
      'Extrusão/bisel (sp3d) não fazem parte: são aproximação conhecida (effect.3d).',
    ]),
  ];
}

// ---------------------------------------------------------------------------
// 11. GIF/WebP animado congelado no `?still=`
// ---------------------------------------------------------------------------

function freezeCheck(ctx: FeatureContext): FeatureCheck {
  const occ: FeatureCheck['occurrences'] = [];
  let frozen = 0;
  let failed = 0;
  let slides = 0;
  for (const item of ctx.items) {
    const anim = item.exp.objects.filter((o) => o.animatedImage);
    if (!anim.length) continue;
    for (const o of anim) occ.push({ slideId: item.slide.id, objectId: o.id });
    if (item.entry?.frozen) {
      slides++;
      frozen += item.entry.frozen.frozen;
      failed += item.entry.frozen.failed;
    }
  }
  return {
    id: 'gif-congelado',
    title: 'GIF/WebP animado congelado no 1º quadro na captura (?still=)',
    occurrences: occ,
    measures: { 'slides com animação': slides, congeladas: frozen, falhas: failed },
    verdict:
      occ.length === 0
        ? 'sem-ocorrencia'
        : slides === 0
          ? 'nao-verificavel'
          : failed === 0 && frozen >= occ.length
            ? 'confirmado'
            : 'divergente',
    notes: [
      'A captura congela o 1º quadro com ImageDecoder antes do screenshot (page.ts, pageFreezeAnimated): a medida fica determinística. O player ainda NÃO congela no ?still= (Pedido ao T10): fora da ferramenta, a captura de um GIF continua dependendo do instante.',
    ],
  };
}

// ---------------------------------------------------------------------------
// 12. Sentido das transições de slide (push/cover/pull/wipe/split)
// ---------------------------------------------------------------------------

function transitionDirCheck(ctx: FeatureContext): FeatureCheck {
  const list = ctx.audits.filter((a) => a.expectedDir !== undefined && a.observedKind !== 'erro');
  const measures: Record<string, string | number> = {};
  for (const a of list)
    measures[`${a.type} ${a.dir ?? '(padrão)'} ${a.from} → ${a.to}`] =
      `esperado ${a.expectedDir}, executado ${a.observedDir ?? '?'}`;
  const exact = list.filter((a) => a.type === 'push' || a.type === 'wipe');
  const ok = exact.every((a) => a.observedDir === a.expectedDir);
  const approxBad = list.filter((a) => !(a.type === 'push' || a.type === 'wipe') && a.observedDir !== a.expectedDir);
  return {
    id: 'transicao-sentido',
    title: 'Sentido das transições de slide (push, wipe e as aproximadas)',
    occurrences: list.map((a) => ({ slideId: a.to, note: `${a.type} ${a.dir ?? ''}` })),
    measures,
    verdict:
      list.length === 0 ? 'nao-verificavel' : !ok ? 'divergente' : approxBad.length ? 'aproximado' : 'confirmado',
    notes: [
      'Régua do player (FORMATO §5.8, runtime dirOffset/wipeClip): dir = sentido do MOVIMENTO (push u = o slide novo sobe de baixo; wipe r = revela da esquerda para a direita). A sonda mede o deslocamento/recorte das camadas quadro a quadro no Edge.',
      'O lado do PowerPoint não é observável aqui (renders só em repouso, sem vídeo): a ferramenta confere que o player executa a regra documentada, em todas as amostras.',
      ...approxBad.map(
        (a) =>
          `${a.type} ${a.dir ?? ''} (${a.to}): executado ${a.observedDir ?? '?'} × ${a.expectedDir} — transição aproximada (DECISOES #19).`,
      ),
    ],
  };
}

// ---------------------------------------------------------------------------

export async function checkFeatures(ctx: FeatureContext): Promise<FeatureCheck[]> {
  return [
    ...wipeChecks(ctx),
    bounceCheck(ctx),
    chainCheck(ctx),
    morphGroupCheck(ctx),
    ...(await pixelChecks(ctx)),
    freezeCheck(ctx),
    transitionDirCheck(ctx),
  ];
}
