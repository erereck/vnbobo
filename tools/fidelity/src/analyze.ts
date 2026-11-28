/**
 * Camadas RENDER, RUNTIME, PLAYER e PIXEL da checagem de sanidade: o que o slide importado
 * promete (`expect.ts`) × o que o player executou no Edge (`page.ts`) × o render do PowerPoint
 * (só para ordenar e para dar evidência). Puro: recebe os dados guardados no cache e devolve
 * achados — recalibrar um limiar (config.ts) não exige capturar de novo.
 */
import type { ImportWarning, Rect } from '@vnbobo/format';
import { SANITY_CONFIG, SEVERITY_WEIGHT } from './config.ts';
import {
  revealForProbe,
  type Channel,
  type ExpectedEffect,
  type ExpectedObject,
  type ExpectedSlide,
} from './expect.ts';
import { diffBlobs, overlapArea, regionDiff, type LowMask } from './pixels.ts';
import type { ProbeObject, StaticProbe, TimelineProbe, Trace } from './probe-types.ts';
import { finding } from './structural.ts';
import type { Finding, KnownApprox } from './types.ts';

/** O que aconteceu no navegador enquanto o slide estava na tela. */
export interface SlideEvents {
  console: { type: string; text: string }[];
  requests: { url: string; status: number; failure?: string }[];
  /** Entradas novas de `__vnbobo.errors()`. */
  errors: string[];
  stillError?: string;
}

export interface SlideEvidence {
  exp: ExpectedSlide;
  stat: StaticProbe | null;
  tl: TimelineProbe | null;
  events: SlideEvents;
  mask: LowMask | null;
  mode: 'static' | 'end';
  stage: { w: number; h: number };
  /** Fontes AUTORADAS com substituta de métrica compatível (`Project.fonts.substitutions`): mesmo layout do original. */
  sameLayoutFonts?: ReadonlySet<string>;
}

const rectOf = (r: readonly [number, number, number, number]): Rect => ({ x: r[0], y: r[1], w: r[2], h: r[3] });
const fmt = (n: number, d = 0): string => n.toFixed(d);

/** Códigos do importador que explicam diferença de pixel (aproximações conhecidas). */
export const KNOWN_APPROX_CODES: readonly string[] = [
  'effect.3d',
  'effect.scene3d',
  'effect.perspectiveShadow',
  'text.3d',
  'text.decorativeFont',
  'text.symbolFont',
  'text.fontSubstituted',
  'fill.pattern',
  'fill.groupGradient',
  'fill.backgroundApprox',
  'line.gradient',
  'image.wdpIgnored',
  'data.imageApprox',
  'transition.approx',
  'anim.approx',
  'anim.filterApprox',
];

export function knownApprox(warnings: readonly ImportWarning[]): KnownApprox[] {
  const counts = new Map<string, number>();
  for (const w of warnings) if (KNOWN_APPROX_CODES.includes(w.code)) counts.set(w.code, (counts.get(w.code) ?? 0) + 1);
  return [...counts].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------------------
// Render (repouso)
// ---------------------------------------------------------------------------

/**
 * O objeto devia estar desenhado no repouso? Falso quando ele ou um ancestral está oculto (salvo
 * os `revealed` pela sonda da timeline), é mídia "ocultar quando parada" ou tem `visibleWhen`
 * falso no estado inicial.
 */
function expectedVisible(
  o: ExpectedObject,
  exp: ExpectedSlide,
  probe: Map<string, ProbeObject>,
  revealed: ReadonlySet<string> = new Set(),
): boolean {
  for (let cur: ExpectedObject | undefined = o; cur; cur = cur.parent ? exp.byId.get(cur.parent) : undefined) {
    if ((cur.hidden && !revealed.has(cur.id)) || cur.hideWhenStopped) return false;
    if (cur.conditional && probe.get(cur.id)?.when === false) return false;
  }
  return true;
}

function renderChecks(ev: SlideEvidence, out: Finding[]): void {
  const { exp, stat } = ev;
  if (!stat?.ok) return;
  const probe = new Map(stat.objects.map((p) => [p.id, p] as const));
  const animated = new Set(exp.effects.map((e) => e.object));
  const g = SANITY_CONFIG.geometry;
  for (const o of exp.objects) {
    const p = probe.get(o.id);
    if (!p) {
      out.push(
        finding('render.objectMissing', `objeto ${o.id} (${o.kind}) não foi montado`, { objectId: o.id, box: o.world }),
      );
      continue;
    }
    if (o.conditional && p.when === false && !o.hidden)
      out.push(
        finding('render.hiddenByLogic', `objeto ${o.id}: visibleWhen falso no estado inicial`, {
          objectId: o.id,
          box: o.world,
        }),
      );
    // no modo `end` o estado dos animados vem da timeline (a sonda da timeline confere)
    if (ev.mode === 'end' && animated.has(o.id)) continue;
    // mídia "ocultar quando parada": o render esconde só a pintura (o `.nv-o` fica visível)
    if (o.hideWhenStopped) continue;
    const want = expectedVisible(o, exp, probe);
    const tiny = o.world.w < 0.5 && o.world.h < 0.5;
    if (want && !p.drawn && !tiny)
      out.push(
        finding(
          'render.objectMissing',
          `objeto ${o.id} (${o.kind}) devia aparecer e não foi desenhado (opacidade ${fmt(p.op, 2)})`,
          { objectId: o.id, box: o.world },
        ),
      );
    else if (!want && p.drawn)
      out.push(
        finding('render.objectExtra', `objeto ${o.id} (${o.kind}) devia estar oculto e foi desenhado`, {
          objectId: o.id,
          box: o.world,
        }),
      );
    // câmera 3D: o DOM é projetado (a caixa medida não é a do plano)
    if (p.drawn && want && !o.camera3d) {
      const r = rectOf(p.rect);
      const a = o.world;
      const dc = Math.hypot(r.x + r.w / 2 - (a.x + a.w / 2), r.y + r.h / 2 - (a.y + a.h / 2));
      const ds = Math.max(Math.abs(r.w - a.w), Math.abs(r.h - a.h));
      if (dc > g.renderPt || ds > Math.max(g.renderPt, 0.02 * Math.max(a.w, a.h)))
        out.push(
          finding(
            'render.geometry',
            `objeto ${o.id}: desenhado em (${fmt(r.x)}, ${fmt(r.y)}) ${fmt(r.w)}×${fmt(r.h)} pt × projeto (${fmt(a.x)}, ${fmt(a.y)}) ${fmt(a.w)}×${fmt(a.h)} pt`,
            { objectId: o.id, box: a, data: { centerPt: Math.round(dc * 10) / 10, sizePt: Math.round(ds * 10) / 10 } },
          ),
        );
    }
    if (want && p.img && p.img.broken > 0)
      out.push(
        finding('render.imageBroken', `objeto ${o.id}: ${p.img.broken} imagem(ns) sem carregar`, {
          objectId: o.id,
          box: o.world,
        }),
      );
  }
  // o player montou um objeto que o projeto não tem (site servido ≠ projeto: build velho, edição)
  for (const p of stat.objects)
    if (!exp.byId.has(p.id) && p.drawn)
      out.push(
        finding('render.objectExtra', `objeto ${p.id} desenhado pelo player e ausente do projeto`, {
          objectId: p.id,
          box: rectOf(p.rect),
        }),
      );
  for (const id of stat.extraDom)
    out.push(finding('render.objectExtra', `elemento ${id} no DOM sem objeto no slide`, { objectId: id }));
}

// ---------------------------------------------------------------------------
// Texto
// ---------------------------------------------------------------------------

function textChecks(ev: SlideEvidence, out: Finding[]): void {
  const { exp, stat, mask, stage } = ev;
  if (!stat?.ok) return;
  const t = SANITY_CONFIG.text;
  const failedFonts = new Set(stat.fontsFailed);
  const fontHits = new Map<string, string[]>();
  // conteúdo de texto desenhado de cada objeto (pt): transbordo que cai em CIMA de outro texto
  // prejudica a leitura (vira erro)
  const texts: { id: string; r: Rect }[] = [];
  // desenhos (não fundos de tela cheia) que um transbordo pode cobrir
  const drawnRects = stat.objects
    .filter((x) => x.drawn && x.rect[2] * x.rect[3] < 0.85 * stage.w * stage.h && exp.byId.get(x.id)?.kind !== 'group')
    .map((x) => ({ id: x.id, r: rectOf(x.rect) }));
  for (const p of stat.objects)
    if (p.drawn && p.text?.content) {
      const [l, tp, r, b] = p.text.content;
      texts.push({ id: p.id, r: { x: l, y: tp, w: r - l, h: b - tp } });
    }
  for (const p of stat.objects) {
    const o = exp.byId.get(p.id);
    if (!o || !p.text || !p.drawn || o.rotated || o.camera3d) continue;
    if (p.text.family && failedFonts.has(p.text.family)) {
      const list = fontHits.get(p.text.family) ?? [];
      list.push(p.id);
      fontHits.set(p.text.family, list);
    }
    const c = p.text.content;
    if (!c) continue;
    // referência = a caixa do OBJETO (o texto nas margens internas continua dentro do balão)
    const [bl, bt, br, bb] = [p.rect[0], p.rect[1], p.rect[0] + p.rect[2], p.rect[1] + p.rect[3]];
    const [cl, ct, cr, cb] = c;
    const lineH = Math.max(1, p.text.lineH);
    const tol = Math.max(t.overflowPt, t.overflowLineFrac * lineH);
    const over = { top: bt - ct, bottom: cb - bb, left: bl - cl, right: cr - br };
    const vert = Math.max(over.top, over.bottom);
    const horiz = Math.max(over.left, over.right);
    if (vert <= tol && horiz <= tol) continue;
    // faixa do transbordo (pt), para a evidência de pixel e o destaque
    const bands: Rect[] = [];
    if (over.top > tol) bands.push({ x: cl, y: ct, w: cr - cl, h: over.top });
    if (over.bottom > tol) bands.push({ x: cl, y: bb, w: cr - cl, h: over.bottom });
    if (over.left > tol) bands.push({ x: cl, y: ct, w: over.left, h: cb - ct });
    if (over.right > tol) bands.push({ x: br, y: ct, w: over.right, h: cb - ct });
    const cut =
      (over.top > tol && ct < -t.cutPt) ||
      (over.bottom > tol && cb > stage.h + t.cutPt) ||
      (over.left > tol && cl < -t.cutPt) ||
      (over.right > tol && cr > stage.w + t.cutPt);
    let bandDiff: number | null = null;
    if (mask) {
      let cells = 0;
      let diff = 0;
      for (const b of bands) {
        const r = regionDiff(mask, b);
        cells += r.cells;
        diff += r.frac * r.cells;
      }
      if (cells > 0) bandDiff = diff / cells;
    }
    const lines = vert / lineH;
    const box: Rect = {
      x: Math.min(bl, cl),
      y: Math.min(bt, ct),
      w: Math.max(br, cr) - Math.min(bl, cl),
      h: Math.max(bb, cb) - Math.min(bt, ct),
    };
    const where = [
      over.top > tol ? `${fmt(over.top)} pt acima` : '',
      over.bottom > tol ? `${fmt(over.bottom)} pt abaixo` : '',
      over.left > tol ? `${fmt(over.left)} pt à esquerda` : '',
      over.right > tol ? `${fmt(over.right)} pt à direita` : '',
    ]
      .filter(Boolean)
      .join(', ');
    // só anotação: na faixa do transbordo o PowerPoint tem conteúdo parecido (a comparação
    // TOLERANTE é cega para traço fino de letra, então não rebaixa a severidade)
    const sameAsPpt = bandDiff !== null && bandDiff < 0.15;
    // o transbordo cai sobre o texto de outro objeto?
    const hits = texts.filter(
      (x) => x.id !== p.id && bands.some((b) => overlapArea(b, x.r) >= 0.25 * lineH * Math.min(b.w, x.r.w)),
    );
    // o transbordo cobre OUTRO desenho (não fundo de tela cheia, não o próprio nem a família dele)?
    const family = new Set<string>([p.id]);
    for (let cur = o.parent; cur; cur = exp.byId.get(cur)?.parent ?? null) family.add(cur);
    const covers = drawnRects.filter(
      (x) =>
        !family.has(x.id) &&
        exp.byId.get(x.id)?.parent !== p.id &&
        bands.some((b) => overlapArea(b, x.r) >= 0.25 * Math.min(b.w * b.h, x.r.w * x.r.h)),
    );
    // layout herdado: substituta de métrica compatível + escrita latina = as linhas quebram como
    // no original, então o transbordo já existia no PowerPoint (ex.: texto "glitch" de propósito)
    // (e o texto desenhado tem o tamanho do projeto: linha ≤ 1,6 × a maior letra — senão o layout
    // não é o do original, ex.: site servido diferente do projeto)
    const inherited =
      o.latinText &&
      o.fonts.length > 0 &&
      o.fonts.every((f) => ev.sameLayoutFonts?.has(f) || f === p.text?.family) &&
      lineH <= t.sameSizeLineFrac * Math.max(1, o.maxSize);
    // DECISOES #19: o que prejudica é texto cortado ou por cima de outro texto (erro); sair de um
    // balão PINTADO aparece (aviso; erro com `errorLines`+ linhas); de uma caixa sem pintura a
    // borda não aparece (info), salvo se cobrir outro desenho ou passar de `errorLines` linhas (aviso)
    const many = lines >= t.errorLines;
    const base: Finding['severity'] =
      cut || hits.length ? 'erro' : o.painted ? (many ? 'erro' : 'aviso') : many || covers.length ? 'aviso' : 'info';
    // herdado do original: o transbordo simples desce UM nível (corte e texto por cima de outro não)
    const severity: Finding['severity'] =
      inherited && !cut && !hits.length ? (base === 'erro' ? 'aviso' : 'info') : base;
    const font = o.font && p.text.family && o.font !== p.text.family ? `; fonte ${o.font} → ${p.text.family}` : '';
    out.push(
      finding(
        cut ? 'text.cut' : 'text.overflow',
        `texto de ${p.id} sai da caixa ${where} (≈ ${fmt(lines, 1)} linha(s); autofit ${o.autofit ?? '?'}${font})${
          cut ? ', e sai do slide' : ''
        }${hits.length ? `; cai sobre o texto de ${hits.map((x) => x.id).join(', ')}` : ''}${
          bandDiff !== null ? `; faixa × PowerPoint ${fmt(bandDiff * 100)} % diferente` : ''
        }${sameAsPpt ? ' (a faixa parece igual no PowerPoint)' : ''}${o.painted ? '' : ' (caixa sem preenchimento nem contorno)'}${
          !o.painted && covers.length ? `; cobre ${covers.length} outro(s) desenho(s)` : ''
        }${inherited ? ' (layout herdado: fonte de métrica compatível, o original também transborda)' : ''}`,
        {
          objectId: p.id,
          box,
          severity,
          data: {
            lines: Math.round(lines * 10) / 10,
            cut,
            overlaps: hits.length,
            bandDiff: bandDiff === null ? null : Math.round(bandDiff * 100) / 100,
          },
        },
      ),
    );
  }
  for (const [family, ids] of fontHits)
    out.push(
      finding('text.font', `fonte "${family}" não carregou (${ids.length} texto(s))`, { objectId: ids[0] as string }),
    );
}

// ---------------------------------------------------------------------------
// Player (console, rede, erros do jogo)
// ---------------------------------------------------------------------------

function playerChecks(ev: SlideEvidence, out: Finding[]): void {
  const e = ev.events;
  if (e.stillError) out.push(finding('player.still', `o slide não montou: ${e.stillError}`));
  const consoles = new Map<string, number>();
  for (const m of e.console) {
    const key = `${m.type}: ${m.text.slice(0, 200)}`;
    consoles.set(key, (consoles.get(key) ?? 0) + 1);
  }
  for (const [text, n] of [...consoles].slice(0, 6))
    out.push(finding('player.console', n > 1 ? `${text} (×${n})` : text, { data: { count: n } }));
  const seen = new Set<string>();
  for (const r of e.requests) {
    let path = r.url;
    try {
      path = new URL(r.url).pathname;
    } catch {
      // URL relativa
    }
    if (seen.has(path)) continue;
    seen.add(path);
    if (seen.size > 6) break;
    out.push(finding('player.request', `${r.failure ?? `HTTP ${r.status}`} ${path}`, { data: { status: r.status } }));
  }
  const errs = new Map<string, number>();
  for (const m of e.errors) errs.set(m.slice(0, 200), (errs.get(m.slice(0, 200)) ?? 0) + 1);
  for (const [text, n] of [...errs].slice(0, 6))
    out.push(finding('player.errors', n > 1 ? `${text} (×${n})` : text, { data: { count: n } }));
}

// ---------------------------------------------------------------------------
// Runtime (timeline executada × efeitos importados)
// ---------------------------------------------------------------------------

interface SampleRange {
  /** Índices da amostra em [S, E]. */
  from: number;
  to: number;
}

function indexAtOrAfter(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] as number) < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function indexBefore(times: readonly number[], t: number): number {
  return indexAtOrAfter(times, t) - 1;
}

/** Passo local da grade de tempos perto de `t`. */
function stepAt(times: readonly number[], t: number): number {
  const i = Math.min(Math.max(1, indexAtOrAfter(times, t)), times.length - 1);
  return Math.max(1, (times[i] as number) - (times[i - 1] as number));
}

/** Canais que MUDARAM entre os índices `from..to` (inclusive) do traço. */
export function executedChannels(tr: Trace, clips: readonly string[], w: SampleRange): Set<Channel> {
  const c = SANITY_CONFIG.timeline;
  const out = new Set<Channel>();
  let minCx = Infinity;
  let maxCx = -Infinity;
  let minCy = Infinity;
  let maxCy = -Infinity;
  let minS = Infinity;
  let maxS = -Infinity;
  let minR = Infinity;
  let maxR = -Infinity;
  let rot0: number | null = null;
  let minOp = Infinity;
  let maxOp = -Infinity;
  let midOp = false;
  let vis0: number | null = null;
  for (let i = w.from; i <= w.to; i++) {
    const v = tr.v[i] ?? 0;
    if (vis0 === null) vis0 = v;
    else if (v !== vis0) out.add('vis');
    if (!v) continue;
    const cx = tr.cx[i] as number;
    const cy = tr.cy[i] as number;
    minCx = Math.min(minCx, cx);
    maxCx = Math.max(maxCx, cx);
    minCy = Math.min(minCy, cy);
    maxCy = Math.max(maxCy, cy);
    const sx = tr.sx[i] as number;
    const sy = tr.sy[i] as number;
    minS = Math.min(minS, sx, sy);
    maxS = Math.max(maxS, sx, sy);
    // ângulo relativo ao 1º visível, em (−180, 180]: 179,5° → −179,5° é 1° e não 359°
    const r = tr.rot[i] as number;
    rot0 ??= r;
    const d = ((((r - rot0 + 180) % 360) + 360) % 360) - 180;
    minR = Math.min(minR, d);
    maxR = Math.max(maxR, d);
    const op = tr.op[i] as number;
    minOp = Math.min(minOp, op);
    maxOp = Math.max(maxOp, op);
    if (op > c.fadeMin && op < 1 - c.fadeMin) midOp = true;
    if ((tr.clip[i] ?? 0) !== 0 && clips[tr.clip[i] as number]) out.add('clip');
  }
  if (Number.isFinite(minCx) && Math.max(maxCx - minCx, maxCy - minCy) > c.movePt) out.add('move');
  if (Number.isFinite(minS) && maxS > 0 && (maxS - minS) / Math.max(maxS, 1e-6) > c.scaleFrac) out.add('scale');
  if (Number.isFinite(minR) && maxR - minR > c.rotDeg) out.add('rotate');
  if (midOp && maxOp - minOp > 0.1) out.add('fade');
  return out;
}

const CHANNEL_PT: Readonly<Record<Channel, string>> = {
  vis: 'aparecer/sumir',
  move: 'mover',
  scale: 'escalar',
  rotate: 'girar',
  fade: 'esmaecer',
  clip: 'recortar',
};

const listCh = (s: Iterable<Channel>): string => [...s].map((c) => CHANNEL_PT[c]).join(', ') || 'nada';

function effectLabel(e: ExpectedEffect): string {
  return `efeito ${e.id !== undefined ? `cTn ${e.id}` : `#${e.ordinal}`} (${e.cls}${e.presetId !== undefined ? ` ${e.presetId}` : ''}) em ${e.object}`;
}

function timelineChecks(ev: SlideEvidence, out: Finding[]): { probed: number; total: number } {
  const { exp, tl, stat } = ev;
  const visual = exp.effects.filter((e) => e.cls !== 'media' && e.cls !== 'verb' && e.partial !== 'background');
  if (!visual.length) return { probed: 0, total: 0 };
  if (!tl) return { probed: 0, total: visual.length };
  if (!tl.ok) {
    out.push(finding('anim.probe', `timeline não sondada: ${tl.error ?? '?'}`));
    return { probed: 0, total: visual.length };
  }
  const c = SANITY_CONFIG.timeline;
  const probeObj = new Map((stat?.objects ?? []).map((p) => [p.id, p] as const));
  // mesma regra da sonda: ocultos revelados pelo mundo para sondar os efeitos deles
  const revealed = new Set(revealForProbe(exp, Object.keys(tl.traces)));
  const times = tl.times;
  const groupStart = new Map(tl.groups.map((g) => [g.key, g] as const));
  // efeitos por objeto, na ordem do relógio sondado
  type Sched = { e: ExpectedEffect; S: number; E: number; vis?: number };
  const sched: Sched[] = [];
  for (const e of visual) {
    const g = groupStart.get(e.group);
    if (!g) continue;
    const S = g.start + e.start;
    const E = g.start + Math.min(Number.isFinite(e.end) ? e.end : g.window, g.window + 1);
    sched.push({ e, S, E, ...(e.visAt !== undefined ? { vis: g.start + e.visAt } : {}) });
  }
  const byObject = new Map<string, Sched[]>();
  for (const s of sched) {
    const list = byObject.get(s.e.object) ?? [];
    list.push(s);
    byObject.set(s.e.object, list);
  }
  for (const list of byObject.values()) list.sort((a, b) => a.S - b.S || a.e.ordinal - b.e.ordinal);
  let probed = 0;
  for (const s of sched) {
    const { e, S, E } = s;
    const o = exp.byId.get(e.object);
    const tr = tl.traces[e.object];
    if (!o || !tr) continue;
    // objeto que não aparece no repouso (oculto, visibleWhen falso): a timeline não o mostra
    if (!expectedVisible(o, exp, probeObj, revealed)) continue;
    probed++;
    if (e.approx.length)
      out.push(
        finding('anim.approx', `${effectLabel(e)}: não desenhado — ${e.approx.join(', ')}`, {
          objectId: e.object,
          ...(e.id !== undefined ? { effectId: e.id } : {}),
          box: o.world,
        }),
      );
    const list = byObject.get(e.object) as Sched[];
    const k = list.indexOf(s);
    const prev = k > 0 ? (list[k - 1] as Sched) : null;
    const next = k + 1 < list.length ? (list[k + 1] as Sched) : null;
    const step = Math.max(stepAt(times, S), stepAt(times, E));
    const tol = c.timeTolMs + 1.5 * step;
    const fx = { objectId: e.object, ...(e.id !== undefined ? { effectId: e.id } : {}), box: o.world };
    const parts = e.partial === 'letters' || e.partial === 'words' || e.partial === 'paragraphs';
    const series: readonly number[] = parts && tr.parts ? tr.parts : tr.v;
    // instante para conferir o estado FINAL: a 1ª amostra a partir do fim (a sonda amostra no
    // tempo exato do runtime, sem atraso de quadro) e ANTES do próximo efeito no mesmo objeto; sem
    // amostra nesse intervalo, ou com repetição (o estado volta a cada volta), não se confere
    const limit = next ? next.S : Infinity;
    let endIdx = -1;
    if (!e.repeats) {
      const i = indexAtOrAfter(times, E);
      if (i < times.length && (times[i] as number) < limit) endIdx = i;
    }
    const startIdx = indexBefore(times, S - 0.5);
    const shown = (i: number): boolean => i >= 0 && i < series.length && (series[i] as number) > 0;
    const full = (i: number): boolean =>
      parts && tr.partsTotal ? (series[i] as number) >= Math.max(1, 0.9 * tr.partsTotal) : shown(i);
    if (parts && !tr.parts) continue;
    if (e.cls === 'entr') {
      if (endIdx >= 0 && endIdx < times.length && !full(endIdx))
        out.push(
          finding(
            'anim.endState',
            `${effectLabel(e)}: depois da entrada o alvo ${parts ? `tem ${series[endIdx]} de ${tr.partsTotal} parte(s) visíveis` : 'continua invisível'} (t = ${fmt(times[endIdx] as number)} ms)`,
            fx,
          ),
        );
      const first = !prev && list.indexOf(s) === 0;
      if (
        first &&
        startIdx >= 0 &&
        shown(startIdx) &&
        (!parts || !tr.partsTotal || (series[startIdx] as number) >= tr.partsTotal)
      )
        out.push(finding('anim.startState', `${effectLabel(e)}: alvo já visível antes da entrada`, fx));
      if (s.vis !== undefined && first) {
        // 1º instante em que aparece, a partir de um pouco antes do início
        // procura até o próximo efeito no mesmo objeto: aparecer MUITO depois também é "outro momento"
        const i0 = Math.max(0, indexAtOrAfter(times, S - tol));
        let tAppear: number | null = null;
        for (let i = i0; i < times.length && (times[i] as number) < limit; i++)
          if (shown(i) && (i === 0 || !shown(i - 1))) {
            tAppear = times[i] as number;
            break;
          }
        if (tAppear !== null && Math.abs(tAppear - s.vis) > tol)
          out.push(
            finding(
              'anim.timing',
              `${effectLabel(e)}: apareceu em ${fmt(tAppear - S)} ms do início do efeito (importado: ${fmt(s.vis - S)} ms)`,
              fx,
            ),
          );
      }
    } else if (e.cls === 'exit') {
      if (
        endIdx >= 0 &&
        endIdx < times.length &&
        shown(endIdx) &&
        !(next && next.e.cls === 'entr' && next.S <= E + tol)
      )
        out.push(
          finding(
            'anim.endState',
            `${effectLabel(e)}: depois da saída o alvo continua visível (t = ${fmt(times[endIdx] as number)} ms)`,
            fx,
          ),
        );
      if (s.vis !== undefined && startIdx >= 0 && shown(startIdx)) {
        const i0 = Math.max(0, indexAtOrAfter(times, S));
        let tGone: number | null = null;
        for (let i = i0; i < times.length && (times[i] as number) <= E + tol; i++)
          if (!shown(i)) {
            tGone = times[i] as number;
            break;
          }
        if (tGone !== null && tGone < s.vis - tol)
          out.push(
            finding(
              'anim.timing',
              `${effectLabel(e)}: sumiu em ${fmt(tGone - S)} ms do início do efeito (importado: ${fmt(s.vis - S)} ms)`,
              fx,
            ),
          );
      }
    }
    const span = E - S;
    // typewriter: as partes aparecem AOS POUCOS dentro da janela (não todas de uma vez)
    if (parts) {
      const total = tr.partsTotal ?? 0;
      if (e.cls === 'entr' && (e.partial === 'letters' || e.partial === 'words') && total > 3 && span >= 3 * step) {
        const i0 = Math.max(0, indexAtOrAfter(times, S));
        const i1 = Math.min(times.length - 1, indexBefore(times, E));
        let progressive = false;
        let firstAt: number | null = null;
        for (let i = i0; i <= i1; i++) {
          const n = series[i] as number;
          if (n > 0 && firstAt === null) firstAt = times[i] as number;
          if (n > 0 && n < total) progressive = true;
        }
        if (!progressive)
          out.push(
            finding(
              'anim.channels',
              `${effectLabel(e)}: o texto apareceu de uma vez (devia surgir ${e.partial === 'letters' ? 'letra a letra' : 'palavra a palavra'})`,
              fx,
            ),
          );
        else if (firstAt !== null && Math.abs(firstAt - S) > tol + (span / Math.max(1, e.parts)) * 2)
          out.push(
            finding(
              'anim.timing',
              `${effectLabel(e)}: a 1ª ${e.partial === 'letters' ? 'letra' : 'palavra'} apareceu em ${fmt(firstAt - S)} ms do início do efeito`,
              fx,
            ),
          );
      }
      continue;
    }
    // forma da animação: canais executados no objeto inteiro
    const w = {
      from: Math.max(0, indexAtOrAfter(times, S)),
      to: Math.min(times.length - 1, indexBefore(times, E + 0.5)),
    };
    if (w.to - w.from < 2) continue;
    const executed = executedChannels(tr, tl.clips, w);
    const wanted = e.channels.filter((ch) => ch !== 'vis');
    // efeitos curtos demais para ver valores intermediários de opacidade/recorte
    const observable = wanted.filter((ch) => (ch === 'fade' || ch === 'clip' ? span >= 3 * step : span >= 2 * step));
    const missing = observable.filter((ch) => !executed.has(ch));
    if (observable.length && missing.length === observable.length && !executed.has('vis') && executed.size === 0)
      out.push(
        finding(
          'anim.notExecuted',
          `${effectLabel(e)}: nenhuma mudança visível em ${fmt(span)} ms (devia ${listCh(observable)})`,
          fx,
        ),
      );
    else if (missing.length)
      out.push(
        finding(
          'anim.channels',
          `${effectLabel(e)}: devia ${listCh(observable)}; executou ${listCh(executed)} (faltou ${listCh(missing)})`,
          { ...fx, data: { missing: missing.join(',') } },
        ),
      );
    // caminho de movimento: deslocamento executado × fim do caminho importado
    if (e.path && !e.repeats) {
      const i0 = indexBefore(times, S + 0.5);
      const i1 = endIdx >= 0 ? endIdx : indexBefore(times, E + 0.5);
      if (i0 >= 0 && i1 > i0 && tr.v[i1] && (tr.v[i0] || tr.v[i0 + 1])) {
        const a = tr.v[i0] ? i0 : i0 + 1;
        const dx = (tr.cx[i1] as number) - (tr.cx[a] as number);
        const dy = (tr.cy[i1] as number) - (tr.cy[a] as number);
        const err = Math.hypot(dx - e.path.dx, dy - e.path.dy);
        const len = Math.hypot(e.path.dx, e.path.dy);
        if (err > Math.max(c.pathTolPt, c.pathTolFrac * len))
          out.push(
            finding(
              'anim.path',
              `${effectLabel(e)}: andou (${fmt(dx)}, ${fmt(dy)}) pt; o caminho importado termina em (${fmt(e.path.dx)}, ${fmt(e.path.dy)}) pt`,
              { ...fx, data: { errPt: Math.round(err) } },
            ),
          );
      }
    }
    // salto (descontinuidade) no meio do efeito
    if (!e.repeats) {
      const speeds: number[] = [];
      for (let i = w.from + 1; i <= w.to; i++) {
        if (!tr.v[i] || !tr.v[i - 1]) continue;
        const dt = (times[i] as number) - (times[i - 1] as number);
        const d = Math.hypot(
          (tr.cx[i] as number) - (tr.cx[i - 1] as number),
          (tr.cy[i] as number) - (tr.cy[i - 1] as number),
        );
        speeds.push(d / Math.max(1, dt));
      }
      if (speeds.length >= 4) {
        const sorted = [...speeds].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)] as number;
        const others = sched.filter((x) => x !== s && x.e.object === e.object);
        for (let i = w.from + 1; i <= w.to; i++) {
          if (!tr.v[i] || !tr.v[i - 1]) continue;
          const t0 = times[i - 1] as number;
          const t1 = times[i] as number;
          const dt = t1 - t0;
          const d = Math.hypot(
            (tr.cx[i] as number) - (tr.cx[i - 1] as number),
            (tr.cy[i] as number) - (tr.cy[i - 1] as number),
          );
          const limitPt = Math.max((c.jumpPtPer20Ms * dt) / 20, 6 * median * dt + 20);
          if (d <= limitPt) continue;
          const nearOther = others.some((x) => Math.abs(x.S - t0) <= step * 1.5 || Math.abs(x.E - t0) <= step * 1.5);
          if (nearOther || Math.abs(t0 - S) <= step || Math.abs(t1 - E) <= step) continue;
          out.push(
            finding(
              'anim.jump',
              `${effectLabel(e)}: salto de ${fmt(d)} pt em ${fmt(dt)} ms (t = ${fmt(t0 - S)} ms do efeito)`,
              {
                ...fx,
                data: { jumpPt: Math.round(d), atMs: Math.round(t0 - S) },
              },
            ),
          );
          break;
        }
      }
    }
  }
  return { probed, total: visual.length };
}

// ---------------------------------------------------------------------------
// Pixels (evidência e ordenação)
// ---------------------------------------------------------------------------

function pixelChecks(ev: SlideEvidence, out: Finding[]): void {
  const { exp, stat, mask, stage } = ev;
  if (!mask || !stat?.ok) return;
  const p = SANITY_CONFIG.pixel;
  const slideArea = stage.w * stage.h;
  const drawn = stat.objects.filter((o) => o.drawn).map((o) => ({ id: o.id, r: rectOf(o.rect) }));
  // regiões de objetos (folhas e grupos), sem os fundos de tela cheia
  const regions: { id: string; r: Rect; frac: number; cells: number }[] = [];
  for (const d of drawn) {
    const o = exp.byId.get(d.id);
    if (!o || o.kind === 'group') continue;
    if (d.r.w * d.r.h > 0.85 * slideArea) continue;
    const rd = regionDiff(mask, d.r);
    if (rd.cells >= p.minRegionCells && rd.frac >= p.regionDiff) regions.push({ id: d.id, r: d.r, ...rd });
  }
  regions.sort((a, b) => b.frac * b.cells - a.frac * a.cells);
  for (const r of regions.slice(0, 5))
    out.push(
      finding('pixel.region', `objeto ${r.id}: ${fmt(r.frac * 100)} % da região diferente do PowerPoint`, {
        objectId: r.id,
        box: r.r,
        data: { frac: Math.round(r.frac * 100) / 100, cells: r.cells },
      }),
    );
  const background = (r: Rect): boolean => r.w * r.h > 0.85 * slideArea;
  let n = 0;
  for (const b of diffBlobs(mask)) {
    const area = b.box.w * b.box.h;
    const covered = drawn.some(
      (d) => !background(d.r) && overlapArea(d.r, b.box) >= 0.25 * Math.min(area, d.r.w * d.r.h),
    );
    if (covered) continue;
    out.push(
      finding(
        'pixel.unexplained',
        `mancha de ${fmt(b.box.w)}×${fmt(b.box.h)} pt diferente do PowerPoint sem objeto nosso por cima (só o fundo)`,
        { box: b.box, data: { cells: b.cells } },
      ),
    );
    if (++n >= 5) break;
  }
}

// ---------------------------------------------------------------------------

export function analyzeSlide(ev: SlideEvidence): { findings: Finding[]; effects: { probed: number; total: number } } {
  const out: Finding[] = [];
  playerChecks(ev, out);
  renderChecks(ev, out);
  textChecks(ev, out);
  const effects = timelineChecks(ev, out);
  if (ev.exp.transition && ev.exp.transition.fidelity !== 'exata')
    out.push(
      finding(
        'transition.approx',
        `transição ${ev.exp.transition.type}${ev.exp.transition.original ? ` (${ev.exp.transition.original})` : ''} → ${ev.exp.transition.kind} (${ev.exp.transition.fidelity})`,
      ),
    );
  pixelChecks(ev, out);
  return { findings: out, effects };
}

/** Pontuação de ordenação: severidades primeiro, pixels desempatam. */
export function slideScore(findings: readonly Finding[], diffLow: number | undefined): number {
  let s = 0;
  for (const f of findings) s += SEVERITY_WEIGHT[f.severity];
  return s + Math.round((diffLow ?? 0) * 1000) / 10;
}
