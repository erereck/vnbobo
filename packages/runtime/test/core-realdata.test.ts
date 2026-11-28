/**
 * T07 — conferência com DADOS REAIS (só na máquina do Erick; pulado sem `local/`). Nenhum
 * conteúdo real entra no repositório: tudo é lido de `local/` em tempo de execução e as
 * mensagens citam só IDs.
 *
 * Parte 1 — `local/prototipo/out/scene.json` (cena do protótipo comprovado). Converte os
 * efeitos do formato do protótipo para `Effect` e confere:
 * 1. typewriter (Zoom por letra): nº de letras = `.ch` do protótipo e, a cada 5 ms, o nº de
 *    letras visíveis e a escala de cada letra iguais à regra do protótipo
 *    (`expandTracks` + `tick` de `player_template.html`);
 * 2. varredura: TODOS os efeitos da cena compilam e amostram sem lançar e sem NaN.
 *
 * Parte 2 — projetos IMPORTADOS em `local/projects/<id>/` (`vnbobo import`; outra pasta com
 * `VNBOBO_PROJECTS_DIR`). O núcleo roda sobre TODOS os slides dos jogos:
 * 1. timeline + relógio: todo slide compila, amostra sem NaN/opacidade fora de [0, 1], todo
 *    slide com `afterMs` sai, e o toque completa a timeline de todo slide `tapAnywhere`;
 * 2. toque × fim natural: em todo slide com timeline finita, tocar a 10/50/90 % do fim natural
 *    dá o MESMO estado visual que a amostra depois do fim natural com os mesmos grupos;
 * 3. typewriter: em TODOS os efeitos `iterate` (letra/palavra, inteiros ou com parágrafos), o
 *    nº de partes no estado do `set` de visibilidade, em cada fronteira de parte, = regra do
 *    protótipo (parte i começa em delay + i × intervalo; `backwards` inverte);
 * 4. Morph: plano válido em toda transição Morph (cada objeto casa uma vez; pares e fades só
 *    com objetos dos dois slides); concordância com a regra do protótipo vai para o log;
 * 5. ações: toda lista de ações de nível mais alto E cada lista aninhada (`then`/`else`,
 *    `onFull`, `onWin`/`onLose`/`onSkip`, `outcomes`), sozinha, roda com um host automático
 *    sem falha;
 * 6. saves: instantâneo → código de save → restauração → instantâneo é idempotente.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  buildProjectIndex,
  childActionLists,
  emptyPlayerProfile,
  findObject,
  forEachActionIn,
  forEachObject,
  iterationUnits,
  worldBounds,
  type Action,
  type Behavior,
  type Effect,
  type JsonValue,
  type Paragraph,
  type Project,
  type ProjectIndex,
  type Rect,
  type SceneObject,
  type SectionFile,
  type SetBehavior,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  behaviorProgress,
  cloneState,
  compileTimeline,
  createEvalContext,
  createRng,
  createSlideClock,
  decodeSaveCode,
  effectNaturalDuration,
  encodeSaveCode,
  enterSlide,
  makeCheckpoint,
  morphContentKey,
  newGameState,
  planMorph,
  restoreSave,
  runActions,
  sampleTimeline,
  snapshotSave,
  takeEntrySnapshot,
  writeWorld,
  type ActionHost,
  type CancelSignal,
  type SampledVisual,
  type TriggerState,
} from '../src/core/index.ts';
import { slideWith, textShape } from './core-support.ts';

const SCENE = resolve(import.meta.dirname, '../../../local/prototipo/out/scene.json');

/* Formato do protótipo (só o que é lido aqui). */
interface ProtoBehavior {
  type: string;
  t: number;
  dur: number | 'indefinite';
  fill?: string;
  repeat?: number | 'indefinite' | null;
  autoRev?: boolean;
  accel?: number;
  decel?: number;
  attr?: string[];
  to?: unknown;
  from?: unknown;
  by?: unknown;
  calc?: string;
  tav?: [number, number | string, string | null][];
  transition?: string;
  filter?: string;
  pathRaw?: string;
  cmd?: string;
  cmdType?: string;
}
interface ProtoEffect {
  t0: number;
  cls: string;
  spid: string;
  repeat?: number | 'indefinite' | null;
  autoRev?: boolean;
  accel?: number;
  decel?: number;
  iterate?: { type: 'lt' | 'wd' | 'el'; backwards: boolean; pct: number | null; abs: number | null } | null;
  bhv: ProtoBehavior[];
}
interface ProtoNode {
  id: string;
  children?: ProtoNode[];
  text?: { html: string };
}
interface ProtoSlide {
  game: string;
  index: number;
  shapes: ProtoNode[];
  timeline?: {
    main: { auto: boolean; effects: ProtoEffect[] }[];
    interactive?: { trigger: string; steps: { effects: ProtoEffect[] }[] }[];
  };
}

const CLASS: Record<string, Effect['class']> = {
  entr: 'entr',
  exit: 'exit',
  emph: 'emph',
  path: 'path',
  mediacall: 'media',
};

function convBehavior(b: ProtoBehavior): Behavior {
  const common: Record<string, unknown> = { delay: b.t, dur: b.dur };
  if (b.fill) common['fill'] = b.fill;
  if (b.repeat !== null && b.repeat !== undefined) common['repeat'] = b.repeat;
  if (b.autoRev) common['autoReverse'] = true;
  if (b.accel) common['accel'] = b.accel;
  if (b.decel) common['decel'] = b.decel;
  const attr = b.attr?.[0] ?? '';
  const opt = (k: string, v: unknown): Record<string, unknown> => (v === undefined || v === null ? {} : { [k]: v });
  switch (b.type) {
    case 'set':
      return { type: 'set', attr, to: b.to, ...common } as Behavior;
    case 'anim':
      return {
        type: 'anim',
        attr,
        ...opt('calc', b.calc),
        ...opt('from', b.from),
        ...opt('to', b.to),
        ...opt('by', b.by),
        ...(b.tav ? { keyframes: b.tav.map(([t, value, fmla]) => ({ t, value, ...(fmla ? { fmla } : {}) })) } : {}),
        ...common,
      } as Behavior;
    case 'animEffect':
      return {
        type: 'animEffect',
        transition: b.transition ?? 'in',
        filter: b.filter ?? 'fade',
        ...common,
      } as Behavior;
    case 'animMotion':
      return {
        type: 'animMotion',
        path: (b.pathRaw ?? '').replace(/\s*E\s*$/, ''),
        origin: 'layout',
        ...common,
      } as Behavior;
    case 'animScale':
    case 'animRot':
      return { type: b.type, ...opt('from', b.from), ...opt('to', b.to), ...opt('by', b.by), ...common } as Behavior;
    case 'cmd':
      return { type: 'cmd', cmdType: b.cmdType ?? 'call', cmd: b.cmd ?? '', ...common } as Behavior;
    default:
      return { type: 'unsupported', element: b.type, reason: 'protótipo', ...common } as Behavior;
  }
}

function convEffect(e: ProtoEffect, object: string): Effect {
  const out: Effect = {
    target: { object },
    class: CLASS[e.cls] ?? 'emph',
    start: 'with',
    delay: e.t0,
    behaviors: e.bhv.map(convBehavior),
  };
  if (e.repeat !== null && e.repeat !== undefined) out.repeat = e.repeat;
  if (e.autoRev) out.autoReverse = true;
  if (e.accel) out.accel = e.accel;
  if (e.decel) out.decel = e.decel;
  if (e.iterate)
    out.iterate = {
      type: e.iterate.type === 'lt' ? 'letter' : e.iterate.type === 'wd' ? 'word' : 'element',
      interval: e.iterate.pct !== null ? { fraction: e.iterate.pct } : { ms: e.iterate.abs ?? 0 },
      backwards: e.iterate.backwards,
    };
  return out;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/** Texto dos parágrafos do HTML do protótipo (marcadores e espaços de largura zero fora). */
function paragraphsFromHtml(html: string): Paragraph[] {
  return html
    .split(/<div class="p"[^>]*>/)
    .slice(1)
    .map((p) => ({
      runs: [
        {
          text: p
            .replace(/<br>/g, '\n')
            .replace(/<span>[^<]*&nbsp;<\/span>/g, '')
            .replace(/&#8203;/g, '')
            .replace(/<[^>]+>/g, '')
            .replace(/&[a-z0-9#]+;/g, (m) => ENTITIES[m] ?? m),
          font: 'A',
          size: 10,
          color: '#000000',
        },
      ],
    }));
}

function findNode(nodes: readonly ProtoNode[], id: string): ProtoNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const c = n.children ? findNode(n.children, id) : null;
    if (c) return c;
  }
  return null;
}

const STAGE = { w: 960, h: 540 };
const geo = (key: string): Rect => {
  const m = /#l(\d+)$/.exec(key);
  return m ? { x: 50 + Number(m[1]), y: 100, w: 12, h: 20 } : { x: 100, y: 100, w: 300, h: 80 };
};

describe.skipIf(!existsSync(SCENE))('dados reais (local/prototipo): typewriter e varredura', () => {
  const scene = existsSync(SCENE)
    ? (JSON.parse(readFileSync(SCENE, 'utf8')) as { slides: ProtoSlide[] })
    : { slides: [] };

  // Timeout explícito (arquiteto, fim da onda 1): no portão GLOBAL, com os outros pacotes em paralelo,
  // a varredura passava dos 5 s padrão do Vitest (5,2 s medidos).
  it(
    'Zoom por letra: letras e nº de letras visíveis por instante = regra do protótipo (todas as ocorrências)',
    { timeout: 60_000 },
    () => {
      let effects = 0;
      let instants = 0;
      for (const s of scene.slides) {
        for (const g of s.timeline?.main ?? [])
          for (const e of g.effects) {
            if (!e.iterate || e.iterate.type !== 'lt') continue;
            const node = findNode(s.shapes, e.spid);
            const html = node?.text?.html ?? '';
            const ch = (html.match(/class="ch"/g) ?? []).length;
            const paragraphs = paragraphsFromHtml(html);
            expect(iterationUnits(paragraphs, 'letter').length, `${s.game} #${s.index}`).toBe(ch);
            const id = 'p.s1/1';
            const slide: Slide = slideWith('p.s1', [textShape(id, '')], {
              timeline: { main: [{ trigger: 'auto', effects: [convEffect(e, id)] }] },
            });
            const obj = slide.objects[0];
            if (obj?.kind === 'shape' && obj.text) obj.text.paragraphs = paragraphs;
            const tl = compileTimeline(slide, () => null);
            // regra do protótipo: stag = pct × natDur; letra i começa em t0 + i × stag (ou n−1−i)
            const natDur = Math.max(
              ...e.bhv.map(
                (b) =>
                  b.t +
                  (b.dur === 'indefinite' ? 0 : b.dur) *
                    (typeof b.repeat === 'number' ? b.repeat : 1) *
                    (b.autoRev ? 2 : 1),
              ),
            );
            const stag = e.iterate.pct !== null ? e.iterate.pct * natDur : (e.iterate.abs ?? 0);
            const setDelay = e.bhv.find((b) => b.type === 'set')?.t ?? 0;
            const zoom = e.bhv.find((b) => b.type === 'anim' && b.attr?.[0] === 'ppt_w');
            const triggers: TriggerState = { started: new Map([['main:0', 0]]) };
            for (let t = 0; t <= tl.autoEnd + 50; t += 5) {
              const vis = sampleTimeline(tl, t, triggers, geo, STAGE).visuals;
              let protoVisible = 0;
              let mineVisible = 0;
              for (let i = 0; i < ch; i++) {
                const begin = e.t0 + (e.iterate.backwards ? ch - 1 - i : i) * stag;
                if (t >= begin + setDelay) protoVisible++;
                const v = vis.get(`${id}#l${i}`);
                if (v?.visible === true) mineVisible++;
                if (zoom && typeof zoom.dur === 'number' && t >= begin) {
                  const p = Math.min(1, (t - begin - zoom.t) / zoom.dur);
                  if (p >= 0) expect(v?.sx, `${s.game} #${s.index} letra ${i} t=${t}`).toBeCloseTo(p, 6);
                }
              }
              expect(mineVisible, `${s.game} #${s.index} t=${t}`).toBe(protoVisible);
              instants++;
            }
            effects++;
          }
      }
      expect(effects).toBe(7);
      expect(instants).toBeGreaterThan(500);
    },
  );

  it('varredura: todos os efeitos da cena compilam e amostram sem lançar e sem NaN', { timeout: 60_000 }, () => {
    let effects = 0;
    let samples = 0;
    for (const s of scene.slides) {
      const tl0 = s.timeline;
      if (!tl0) continue;
      const ids = new Map<string, string>();
      const objectId = (spid: string): string => {
        let id = ids.get(spid);
        if (!id) {
          id = `p.s1/${ids.size + 1}`;
          ids.set(spid, id);
        }
        return id;
      };
      const main = tl0.main.map((g) => ({
        trigger: g.auto ? ('auto' as const) : ('click' as const),
        effects: g.effects.map((e) => convEffect(e, objectId(e.spid))),
      }));
      const interactive = (tl0.interactive ?? []).map((q) => ({
        trigger: objectId(q.trigger),
        groups: q.steps.map((st) => ({
          trigger: 'click' as const,
          effects: st.effects.map((e) => convEffect(e, objectId(e.spid))),
        })),
      }));
      effects += [...main, ...interactive.flatMap((q) => q.groups)].reduce((n, g) => n + g.effects.length, 0);
      const objects = [...ids.values()].map((id) => {
        const spid = [...ids].find(([, v]) => v === id)?.[0] ?? '';
        const node = findNode(s.shapes, spid);
        const o = textShape(id, '');
        if (o.text) o.text.paragraphs = paragraphsFromHtml(node?.text?.html ?? '');
        return o;
      });
      const tl = compileTimeline(slideWith('p.s1', objects, { timeline: { main, interactive } }), () => null);
      const started = new Map<string, number>();
      tl.main.forEach((g) => started.set(g.key, 0));
      tl.interactive.forEach((q) => q.groups.forEach((g) => started.set(g.key, 0)));
      const end = Math.max(
        tl.autoEnd,
        ...tl.main.map((g) => g.end),
        ...tl.interactive.flatMap((q) => q.groups.map((g) => g.end)),
      );
      let prev: number | undefined;
      for (let t = 0; t <= end + 500; t += 20) {
        const r = sampleTimeline(tl, t, { started }, geo, STAGE, prev);
        prev = t;
        for (const [key, v] of r.visuals) {
          for (const n of [v.tx, v.ty, v.sx, v.sy, v.rot, v.opacity])
            expect(Number.isFinite(n), `${s.game} #${s.index} ${key} t=${t}`).toBe(true);
          expect(v.opacity).toBeGreaterThanOrEqual(0);
          expect(v.opacity).toBeLessThanOrEqual(1);
        }
        samples++;
      }
    }
    expect(effects).toBe(43);
    expect(samples).toBeGreaterThan(1000);
  });
});

// ---------------------------------------------------------------------------
// Parte 2 — projetos importados (`local/projects/<id>/`)
// ---------------------------------------------------------------------------

const PROJECTS = process.env['VNBOBO_PROJECTS_DIR'] ?? resolve(import.meta.dirname, '../../../local/projects');
const GAME_IDS = ['subteste', 'salve', 'jantar'].filter((id) => existsSync(join(PROJECTS, id, 'project.json')));
/** Passo da varredura da timeline (ms); a do typewriter é exata (fronteiras das partes). */
const SWEEP_STEP_MS = 50;
/** Os jogos inteiros levam segundos (o padrão do Vitest é 5 s). */
const SLOW = { timeout: 120_000 };
/** Onde tocar, em frações do fim natural da timeline de cada slide. */
const TAP_FRACTIONS = [0.1, 0.5, 0.9];
/**
 * Continuidade: passo da varredura e o que conta como SALTO entre duas amostras com o alvo
 * visível (os presets são contínuos; o mais rápido dos jogos anda < 20 pt em 5 ms).
 */
const CONTINUITY_STEP_MS = 5;
const JUMP_PT = 25;
const JUMP_SCALE = 0.25;

/** Comportamento que mexe em posição/tamanho/escala (o que a continuidade confere). */
function isPositional(b: Behavior): boolean {
  if (b.type === 'animMotion' || b.type === 'animScale') return true;
  return (b.type === 'anim' || b.type === 'set') && /^ppt_[xywh]$/.test(b.attr);
}

function shown(v: SampledVisual): boolean {
  return v.visible !== false && v.opacity > 0.05;
}

/**
 * Instantes (desde o início da timeline) em que um efeito/comportamento REPETIDO do objeto
 * recomeça — o único salto legítimo (um letreiro que volta ao início, um caminho em repeat).
 * Repetição do efeito: início + k × período; do comportamento: início do efeito + o tempo REAL
 * em que o tempo local chega a `delay + k × período` (accel/decel do efeito, 1ª iteração).
 */
function repeatRestarts(slide: Slide, object: string, triggers: TriggerState, horizon: number): number[] {
  const out: number[] = [];
  const tl = slide.timeline;
  if (!tl) return out;
  const groups = [
    ...tl.main.map((gr, i) => ({ key: `main:${i}`, gr })),
    ...(tl.interactive ?? []).flatMap((q, s) => q.groups.map((gr, i) => ({ key: `int:${s}:${i}`, gr }))),
  ];
  for (const { key, gr } of groups) {
    const gs = triggers.started.get(key);
    if (gs === undefined) continue;
    for (const e of gr.effects) {
      if (e.target.object !== object && !e.behaviors.some((b) => b.target?.object === object)) continue;
      const begin = gs + e.delay;
      const speed = e.speed !== undefined && e.speed > 0 ? e.speed : 1;
      const D = effectNaturalDuration(e.behaviors);
      if (e.repeat === 'indefinite' || (e.repeat ?? 1) > 1) {
        const period = (D * (e.autoReverse ? 2 : 1)) / speed;
        const reps = e.repeat === 'indefinite' ? Number.POSITIVE_INFINITY : (e.repeat as number);
        for (let k = 1; k < reps && period > 0 && begin + k * period <= horizon; k++) out.push(begin + k * period);
      }
      // com repetição/duração indefinida num comportamento, o tempo local do efeito não é
      // remapeado nem limitado (FORMATO §7.1: o efeito não termina)
      const infinite = e.behaviors.some((b) => b.repeat === 'indefinite' || b.dur === 'indefinite');
      for (const b of e.behaviors) {
        if (b.repeat === undefined || b.repeat === 1 || b.dur === 'indefinite' || b.dur <= 0) continue;
        const per = b.dur * (b.autoReverse ? 2 : 1);
        const reps = b.repeat === 'indefinite' ? Number.POSITIVE_INFINITY : b.repeat;
        for (let k = 1; k < reps; k++) {
          const local = b.delay + k * per;
          const at = begin + (infinite ? local : effectLocalInstant(e, local, D)) / speed;
          if ((!infinite && local > D) || at > horizon) break;
          out.push(at);
        }
      }
    }
  }
  return out;
}

interface Game {
  project: Project;
  index: ProjectIndex;
  slides: Slide[];
  byId: Map<string, Slide>;
  tables: Map<string, JsonValue>;
}

function loadGame(id: string): Game {
  const dir = join(PROJECTS, id);
  const read = <T>(file: string): T => JSON.parse(readFileSync(join(dir, file), 'utf8')) as T;
  const project = read<Project>('project.json');
  const slides = project.chapters.flatMap((c) => c.sections.flatMap((s) => read<SectionFile>(s.file).slides));
  const tables = new Map<string, JsonValue>();
  for (const t of project.tables) if (existsSync(join(dir, t.file))) tables.set(t.id, read<JsonValue>(t.file));
  return { project, index: buildProjectIndex(project), slides, byId: new Map(slides.map((s) => [s.id, s])), tables };
}

/** Caixa base de cada chave de alvo: a do objeto no slide; partes de texto = caixinhas dentro dela. */
function slideGeometry(slide: Slide): (key: string) => Rect {
  const chains = new Map<string, SceneObject[]>();
  const walk = (objects: readonly SceneObject[], anc: SceneObject[]): void => {
    for (const o of objects) {
      chains.set(o.id, [...anc, o]);
      if (o.kind === 'group') walk(o.children, [...anc, o]);
    }
  };
  walk(slide.objects, []);
  const cache = new Map<string, Rect>();
  return (key) => {
    const hit = cache.get(key);
    if (hit) return hit;
    const hash = key.indexOf('#');
    const chain = chains.get(hash < 0 ? key : key.slice(0, hash));
    let r: Rect = chain ? worldBounds(chain) : { x: 0, y: 0, w: 10, h: 10 };
    const m = /#[lwp](\d+)$/.exec(key);
    if (m) r = { x: r.x + ((Number(m[1]) * 9) % Math.max(10, r.w)), y: r.y, w: 9, h: 18 };
    cache.set(key, r);
    return r;
  };
}

function allEffects(slide: Slide): Effect[] {
  const tl = slide.timeline;
  if (!tl) return [];
  return [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)].flatMap((g) => g.effects);
}

/** Índices GLOBAIS (ordem de `iterationUnits`) das partes que o efeito anima. */
function partsOfEffect(paragraphs: readonly Paragraph[], e: Effect, type: 'letter' | 'word'): number[] {
  const offsets: number[] = [];
  let acc = 0;
  for (const p of paragraphs) {
    offsets.push(acc);
    acc += p.runs.reduce((n, r) => n + r.text.length, 0) + 1;
  }
  const range = e.target.paragraphs;
  const chars = e.target.chars;
  return iterationUnits(paragraphs, type).flatMap((u, i) => {
    if (range && (u.paragraph < range[0] || u.paragraph > range[1])) return [];
    const g = (offsets[u.paragraph] ?? 0) + u.start;
    if (chars && (g < chars[0] || g >= chars[1])) return [];
    return [i];
  });
}

/**
 * Tempo REAL (ms desde o início do efeito, sem `speed`) em que o tempo LOCAL do efeito chega a
 * `local`: inverte (bisseção) o remapeamento de accel/decel/tmFilter do efeito — p → smilEase →
 * tmFilter, FORMATO §7.1 — dentro da 1ª iteração.
 */
function effectLocalInstant(e: Effect, local: number, D: number): number {
  if (local <= 0 || D <= 0 || (e.accel === undefined && e.decel === undefined && e.tmFilter === undefined))
    return local;
  let lo = 0;
  let hi = D;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (behaviorProgress(mid / D, e) * D < local) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Regra de casamento do protótipo (`morph` de `player_template.html`), só para comparação. */
function prototypeMorphPairs(from: readonly SceneObject[], to: readonly SceneObject[]): Set<string> {
  const content = (o: SceneObject): string => {
    if (o.kind === 'image') return `img:${o.image.asset}`;
    const text =
      o.kind === 'shape' && o.text ? o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '';
    if (text) return `txt:${text}`;
    const geometry = 'geometry' in o ? o.geometry : null;
    const fill = 'fill' in o ? o.fill : null;
    return `g:${JSON.stringify(geometry ?? null)}:${JSON.stringify(fill ?? null)}`;
  };
  const used = new Set<SceneObject>();
  const out = new Set<string>();
  for (const n of to) {
    const free = (o: SceneObject): boolean => !used.has(o);
    const m =
      (n.name.startsWith('!!') ? from.find((o) => free(o) && o.name === n.name) : undefined) ??
      from.find((o) => free(o) && o.name === n.name && o.kind === n.kind && content(o) === content(n)) ??
      from.find((o) => free(o) && o.kind === n.kind && content(o) === content(n));
    if (m) {
      used.add(m);
      out.add(`${m.id}>${n.id}`);
    }
  }
  return out;
}

/** Listas de ações de NÍVEL MAIS ALTO de um slide (as aninhadas rodam por dentro). */
function actionLists(slide: Slide): { where: string; list: Action[] }[] {
  const out: { where: string; list: Action[] }[] = [];
  const add = (where: string, list: Action[] | undefined): void => {
    if (list?.length) out.push({ where, list });
  };
  forEachObject(slide.objects, (o) => {
    add('object.click', o.on?.click);
    add('object.hover', o.on?.hover);
    if (o.kind === 'shape' && o.text)
      for (const p of o.text.paragraphs)
        for (const r of p.runs) {
          add('run.click', r.link?.click);
          add('run.hover', r.link?.hover);
        }
    if (o.kind === 'control' && o.control.type === 'textInput') add('control.submit', o.control.onSubmit);
  });
  add('advance.tap', slide.advance.tapActions);
  add('onEnter', slide.onEnter);
  add('onExit', slide.onExit);
  for (const [k, l] of Object.entries(slide.input ?? {})) add(`input.${k}`, l);
  for (const m of [slide.module, slide.challenge]) {
    if (!m) continue;
    add('result.win', m.onWin);
    add('result.lose', m.onLose);
    if ('onSkip' in m) add('result.skip', m.onSkip);
    for (const [k, l] of Object.entries(m.outcomes ?? {})) add(`result.${k}`, l);
  }
  return out;
}

/** Todas as listas ANINHADAS (em qualquer profundidade) de uma lista de ações, não vazias. */
function nestedActionLists(list: readonly Action[]): Action[][] {
  const out: Action[][] = [];
  forEachActionIn(list, { where: '' }, (a) => {
    for (const child of childActionLists(a)) if (child.length) out.push(child);
  });
  return out;
}

/** Host que responde tudo na hora (prompt = "1", módulos/desafios = vitória) e guarda os avisos. */
function autoHost(logs: string[]): ActionHost {
  const noop = (): void => undefined;
  return {
    setVisible: noop,
    setText: noop,
    setImage: noop,
    setPosition: noop,
    media: noop,
    sound: noop,
    music: noop,
    message: () => Promise.resolve(),
    prompt: () => Promise.resolve('1'),
    wait: () => Promise.resolve(),
    pause: noop,
    resume: noop,
    openMenu: noop,
    openUrl: noop,
    save: () => Promise.resolve(),
    checkpoint: noop,
    completeChapter: noop,
    setFlag: noop,
    startModule: () => Promise.resolve('win'),
    challenge: () => Promise.resolve('win'),
    runScript: () => Promise.resolve(),
    log: (level, message) => {
      if (level === 'warn' || level === 'error') logs.push(message);
    },
  };
}

const NEVER_ABORTS: CancelSignal = { aborted: false, addEventListener: () => undefined };

describe.skipIf(GAME_IDS.length === 0)('dados reais (local/projects): o núcleo sobre os jogos importados', () => {
  const games = new Map<string, Game>();
  const game = (id: string): Game => {
    let g = games.get(id);
    if (!g) {
      g = loadGame(id);
      games.set(id, g);
    }
    return g;
  };

  for (const id of GAME_IDS) {
    it(`${id}: timeline — todo slide compila e amostra sem NaN; afterMs sempre sai; o toque completa`, SLOW, () => {
      const g = game(id);
      let effects = 0;
      let frames = 0;
      let withAfterMs = 0;
      let exited = 0;
      let taps = 0;
      const warnings = new Map<string, number>();
      const bad: string[] = [];
      for (const s of g.slides) {
        const tl = compileTimeline(s, () => null);
        effects += allEffects(s).length;
        for (const w of tl.warnings) warnings.set(w, (warnings.get(w) ?? 0) + 1);
        const geo = slideGeometry(s);
        const clock = createSlideClock(tl, s.advance);
        const afterMs = s.advance.afterMs;
        const horizon = Math.min(
          180_000,
          tl.main.reduce((n, gr) => n + gr.end, 0) + (afterMs ?? 0) * (tl.main.length + 1) + 1000,
        );
        let prev: number | undefined;
        let exit = false;
        for (let t = 0; t <= horizon && !exit; t += SWEEP_STEP_MS) {
          exit = clock.update(t).exit;
          const sample = sampleTimeline(tl, t, clock.triggers, geo, STAGE, prev);
          clock.commands(t);
          prev = t;
          frames++;
          for (const [key, v] of sample.visuals)
            if (![v.tx, v.ty, v.sx, v.sy, v.rot, v.opacity].every(Number.isFinite) || v.opacity < 0 || v.opacity > 1)
              bad.push(`${key} t=${t}: amostra inválida`);
        }
        if (afterMs !== undefined) {
          withAfterMs++;
          if (exit) exited++;
          else bad.push(`${s.id}: afterMs ${afterMs} e o slide não saiu em ${horizon} ms`);
        }
        if (s.advance.tapAnywhere) {
          taps++;
          const c = createSlideClock(tl, s.advance);
          c.update(0);
          c.tap(0);
          if (!c.isComplete(0) || c.tap(0) !== 'actions') bad.push(`${s.id}: o 1º toque não completou a timeline`);
        }
      }
      console.log(
        `[T07 ${id}] timeline: ${g.slides.length} slides, ${effects} efeitos, ${frames} quadros; ` +
          `afterMs ${exited}/${withAfterMs} saíram; tapAnywhere ${taps}; avisos ${JSON.stringify(Object.fromEntries(warnings))}`,
      );
      expect(bad.slice(0, 10)).toEqual([]);
      expect(exited).toBe(withAfterMs);
    });

    it(`${id}: toque — o estado visual depois do toque = o do fim natural (mesmos grupos disparados)`, SLOW, () => {
      const g = game(id);
      let slides = 0;
      let checked = 0;
      const bad: string[] = [];
      for (const s of g.slides) {
        if (!s.timeline?.main.length) continue;
        const tl = compileTimeline(s, () => null);
        if (tl.hasInfinite) continue; // nunca termina: não há "fim natural" para comparar
        slides++;
        const geo = slideGeometry(s);
        // fim natural de tudo o que o relógio dispara sozinho (grupos auto + passos de afterMs)
        const natural = createSlideClock(tl, s.advance);
        natural.update(Number.MAX_SAFE_INTEGER);
        let horizon = 0;
        for (const gr of tl.main) {
          const at = natural.triggers.started.get(gr.key);
          if (at !== undefined) horizon = Math.max(horizon, at + gr.end);
        }
        for (const frac of TAP_FRACTIONS) {
          const t = Math.max(1, Math.floor(horizon * frac));
          const c = createSlideClock(tl, s.advance);
          c.update(t);
          if (c.isComplete(t)) continue;
          const before = new Map(c.triggers.started);
          c.tap(t);
          let end = 0;
          for (const gr of tl.main) {
            const at = before.get(gr.key);
            if (at !== undefined) end = Math.max(end, at + gr.end);
          }
          const tapped = sampleTimeline(tl, t, c.triggers, geo, STAGE).visuals;
          const done = sampleTimeline(tl, end + 1, { started: before }, geo, STAGE).visuals;
          checked++;
          for (const [key, x] of tapped) {
            const y = done.get(key);
            const same =
              y !== undefined &&
              Math.abs(x.tx - y.tx) <= 0.01 &&
              Math.abs(x.ty - y.ty) <= 0.01 &&
              Math.abs(x.sx - y.sx) <= 1e-6 &&
              Math.abs(x.sy - y.sy) <= 1e-6 &&
              Math.abs(x.rot - y.rot) <= 1e-6 &&
              Math.abs(x.opacity - y.opacity) <= 1e-6 &&
              x.visible === y.visible &&
              x.clip === y.clip;
            if (!same) {
              bad.push(`${s.id} ${key} toque em ${t}: ${JSON.stringify(x)} × fim ${JSON.stringify(y)}`);
              break;
            }
          }
        }
      }
      console.log(`[T07 ${id}] toque × fim natural: ${checked} toques em ${slides} slides com timeline finita`);
      expect(bad.slice(0, 10)).toEqual([]);
      expect(checked).toBeGreaterThan(0);
    });

    it(
      `${id}: continuidade — sem salto de posição/escala com o alvo visível (passo ${CONTINUITY_STEP_MS} ms), fora recomeço de repeat`,
      SLOW,
      () => {
        const g = game(id);
        let slides = 0;
        let samples = 0;
        let restarts = 0;
        const bad: string[] = [];
        for (const s of g.slides) {
          if (!s.timeline?.main.length || !allEffects(s).some((e) => e.behaviors.some(isPositional))) continue;
          slides++;
          const tl = compileTimeline(s, () => null);
          const geo = slideGeometry(s);
          // sem afterMs, um passo 0 dispara também os grupos click (todos os efeitos são varridos)
          const clock = createSlideClock(tl, s.advance.afterMs !== undefined ? s.advance : { afterMs: 0 });
          const horizon = Math.min(
            60_000,
            tl.main.reduce((n, gr) => n + gr.end, 0) + (s.advance.afterMs ?? 0) * (tl.main.length + 1) + 200,
          );
          let prev: Map<string, SampledVisual> | null = null;
          const reported = new Set<string>();
          for (let t = 0; t <= horizon; t += CONTINUITY_STEP_MS) {
            clock.update(t);
            // timeline finita com todos os grupos disparados e terminados: nada mais se move
            if (!tl.hasInfinite && t > CONTINUITY_STEP_MS) {
              let end = 0;
              let all = true;
              for (const gr of tl.main) {
                const at = clock.triggers.started.get(gr.key);
                if (at === undefined) all = false;
                else end = Math.max(end, at + gr.end);
              }
              if (all && t > end + CONTINUITY_STEP_MS) break;
            }
            const visuals = sampleTimeline(tl, t, clock.triggers, geo, STAGE).visuals;
            samples++;
            if (prev)
              for (const [key, a] of visuals) {
                const b = prev.get(key);
                if (!b || reported.has(key) || !shown(a) || !shown(b)) continue;
                const jump =
                  Math.abs(a.tx - b.tx) > JUMP_PT ||
                  Math.abs(a.ty - b.ty) > JUMP_PT ||
                  Math.max(Math.abs(a.sx - b.sx), Math.abs(a.sy - b.sy)) > JUMP_SCALE;
                if (!jump) continue;
                const object = key.split('#')[0] as string;
                if (
                  repeatRestarts(s, object, clock.triggers, horizon).some((r) => r > t - CONTINUITY_STEP_MS && r <= t)
                ) {
                  restarts++;
                  continue;
                }
                reported.add(key);
                bad.push(
                  `${s.id} ${key} t=${t}: tx ${b.tx.toFixed(1)}→${a.tx.toFixed(1)} ty ${b.ty.toFixed(1)}→${a.ty.toFixed(1)} ` +
                    `sy ${b.sy.toFixed(2)}→${a.sy.toFixed(2)}`,
                );
              }
            prev = visuals;
          }
        }
        console.log(
          `[T07 ${id}] continuidade: ${slides} slides com posição/escala animada, ${samples} amostras; ` +
            `${restarts} recomeços de repeat (legítimos); saltos ${bad.length}`,
        );
        expect(bad.slice(0, 10)).toEqual([]);
      },
    );

    it(
      `${id}: typewriter — em todo efeito iterate, partes no estado do set (em cada fronteira) = regra do protótipo`,
      SLOW,
      () => {
        const g = game(id);
        let iterate = 0;
        let checked = 0;
        let instants = 0;
        const skipped: string[] = [];
        const bad: string[] = [];
        for (const s of g.slides)
          for (const e of allEffects(s)) {
            const iter = e.iterate;
            if (!iter || iter.type === 'element') continue;
            iterate++;
            const o = findObject(s.objects, e.target.object)?.object;
            const vis = e.behaviors.find((b): b is SetBehavior => b.type === 'set' && b.attr === 'style.visibility');
            const parts = o?.kind === 'shape' && o.text ? partsOfEffect(o.text.paragraphs, e, iter.type) : [];
            if (!o || !vis || e.target.background || parts.length === 0) {
              skipped.push(`${s.id} ${e.target.object}`);
              continue;
            }
            const tl = compileTimeline({ ...s, timeline: { main: [{ trigger: 'auto', effects: [e] }] } }, () => null);
            const D = effectNaturalDuration(e.behaviors);
            const interval = 'ms' in iter.interval ? iter.interval.ms : iter.interval.fraction * D;
            const speed = e.speed !== undefined && e.speed > 0 ? e.speed : 1;
            const n = parts.length;
            // o `set` começa no tempo LOCAL do efeito `vis.delay`, que accel/decel do efeito remapeiam
            // (como o `warp` do protótipo antes de `tau < b.t`)
            const setAt = effectLocalInstant(e, vis.delay, D) / speed;
            const begin = (j: number): number => e.delay + (iter.backwards ? n - 1 - j : j) * interval + setAt;
            const want = String(vis.to) !== 'hidden';
            const tag = iter.type === 'letter' ? 'l' : 'w';
            const geo = slideGeometry(s);
            const triggers: TriggerState = { started: new Map([['main:0', 0]]) };
            const instantsToCheck = new Set<number>();
            for (let j = 0; j < n; j++) instantsToCheck.add(begin(j) + 0.001).add(begin(j) - 0.5);
            for (const t of instantsToCheck) {
              const visuals = sampleTimeline(tl, t, triggers, geo, STAGE).visuals;
              let rule = 0;
              let mine = 0;
              for (let j = 0; j < n; j++) {
                if (t >= begin(j)) rule++;
                if (visuals.get(`${o.id}#${tag}${parts[j]}`)?.visible === want) mine++;
              }
              instants++;
              if (rule !== mine) {
                bad.push(`${s.id} ${o.id} t=${t}: regra ${rule}, runtime ${mine} (de ${n})`);
                break;
              }
            }
            checked++;
          }
        console.log(
          `[T07 ${id}] typewriter: ${checked}/${iterate} efeitos iterate conferidos em ${instants} instantes; ` +
            `pulados ${skipped.length}${skipped.length ? ` (${skipped.slice(0, 3).join(', ')}…)` : ''}`,
        );
        expect(bad.slice(0, 10)).toEqual([]);
        expect(checked + skipped.length).toBe(iterate);
      },
    );

    it(`${id}: Morph — plano válido em toda transição Morph (concordância com o protótipo no log)`, SLOW, () => {
      const g = game(id);
      let transitions = 0;
      let sameAsPrototype = 0;
      const rules = new Map<string, number>();
      const bad: string[] = [];
      for (const s of g.slides) {
        if (s.transition?.type !== 'morph') continue;
        const loc = g.index.location.get(s.id);
        const prevId = loc ? g.index.chapterSlides.get(loc.chapter)?.[loc.index - 1] : undefined;
        const prev = prevId ? g.byId.get(prevId) : undefined;
        if (!prev) continue;
        transitions++;
        const hidden = new Set<string>();
        for (const sl of [prev, s])
          forEachObject(sl.objects, (o) => {
            if (o.hidden) hidden.add(o.id);
          });
        const visible = (oid: string): boolean => !hidden.has(oid);
        const plan = planMorph(prev, s, visible);
        const fromTop = prev.objects.filter((o) => visible(o.id));
        const toTop = s.objects.filter((o) => visible(o.id));
        const exactlyOnce = (used: string[], all: readonly SceneObject[]): boolean =>
          used.length === all.length && new Set(used).size === all.length && all.every((o) => used.includes(o.id));
        if (!exactlyOnce([...plan.pairs.map((p) => p.from), ...plan.fadeOut], fromTop))
          bad.push(`${prev.id}→${s.id}: objetos do slide antigo fora do plano ou repetidos`);
        if (!exactlyOnce([...plan.pairs.map((p) => p.to), ...plan.fadeIn], toTop))
          bad.push(`${prev.id}→${s.id}: objetos do slide novo fora do plano ou repetidos`);
        for (const p of plan.pairs) {
          rules.set(p.rule, (rules.get(p.rule) ?? 0) + 1);
          const a = fromTop.find((o) => o.id === p.from);
          const b = toTop.find((o) => o.id === p.to);
          if (!a || !b) bad.push(`${prev.id}→${s.id}: par ${p.from}>${p.to} fora dos slides`);
          else if ((p.rule === 'nameAndContent' || p.rule === 'content') && morphContentKey(a) !== morphContentKey(b))
            bad.push(`${prev.id}→${s.id}: par por conteúdo com conteúdos diferentes`);
        }
        const proto = prototypeMorphPairs(fromTop, toTop);
        if (proto.size === plan.pairs.length && plan.pairs.every((p) => proto.has(`${p.from}>${p.to}`)))
          sameAsPrototype++;
      }
      console.log(
        `[T07 ${id}] Morph: ${transitions} transições; pares por regra ${JSON.stringify(Object.fromEntries(rules))}; ` +
          `plano igual ao do protótipo em ${sameAsPrototype}/${transitions}`,
      );
      expect(bad.slice(0, 10)).toEqual([]);
    });

    it(
      `${id}: ações — toda lista (e cada lista aninhada, sozinha) roda com host automático sem falha`,
      SLOW,
      async () => {
        const g = game(id);
        const profile = emptyPlayerProfile(g.project.id);
        const base = newGameState(g.project, { seed: 'realdata' });
        let lists = 0;
        let executed = 0;
        let nested = 0;
        let nestedExecuted = 0;
        const failures: string[] = [];
        const run = async (s: Slide, where: string, list: readonly Action[]) => {
          const state = cloneState(base);
          enterSlide(state, s.id, g.index, 'goto');
          const rng = createRng(`realdata|${s.id}`);
          const logs: string[] = [];
          const r = await runActions(list, {
            project: g.project,
            index: g.index,
            state,
            rng,
            host: autoHost(logs),
            eval: createEvalContext({ state, rng, tables: g.tables, profile, slide: s, tableDefs: g.project.tables }),
            signal: NEVER_ABORTS,
            ...(where === 'onExit' ? { context: 'onExit' as const } : {}),
          });
          if (r.failed) failures.push(`${s.id} ${where}: ${logs.join(' | ')}`);
          return r.executed;
        };
        for (const s of g.slides)
          for (const { where, list } of actionLists(s)) {
            lists++;
            executed += await run(s, where, list);
            // ramos que o estado de Novo Jogo não alcança (`else`, `onFull`, `onLose`, `outcomes`…)
            // também rodam, cada um sozinho, no mesmo contexto da lista de cima
            for (const child of nestedActionLists(list)) {
              nested++;
              nestedExecuted += await run(s, where, child);
            }
          }
        console.log(
          `[T07 ${id}] ações: ${lists} listas (${executed} ações executadas) + ${nested} listas aninhadas ` +
            `sozinhas (${nestedExecuted} ações); ${failures.length} listas com falha`,
        );
        // Falha aqui = DADO quebrado (alvo/variável/faixa inexistente): bug do importador ou de patch.
        expect(failures.slice(0, 10)).toEqual([]);
      },
    );

    it(`${id}: saves — instantâneo → código → restauração → instantâneo é idempotente`, SLOW, () => {
      const g = game(id);
      const now = new Date('2026-10-12T12:00:00.000Z');
      const state = newGameState(g.project, { seed: 'realdata-save' });
      let trips = 0;
      let longest = 0;
      const bad: string[] = [];
      g.slides.forEach((s, i) => {
        if (i % 10 !== 0) return;
        enterSlide(state, s.id, g.index, 'goto');
        const first = s.objects[0];
        if (first) writeWorld(state.world, first.id, { visible: i % 20 === 0 }, state.chapterId);
        if (i % 30 === 0) state.checkpoint = makeCheckpoint(state);
        takeEntrySnapshot(state);
        for (const kind of ['entry', 'current'] as const) {
          const slot = `auto:${state.chapterId}`;
          const a = snapshotSave(state, g.project, slot, now, kind);
          const code = encodeSaveCode(a);
          const r = restoreSave(decodeSaveCode(code, g.project.id), g.project, g.index);
          const b = snapshotSave(r.state, g.project, slot, now, 'current');
          if (r.runOnEnter !== (kind === 'entry') || r.notes.length > 0)
            bad.push(`${s.id} ${kind}: runOnEnter ${r.runOnEnter}, notas ${r.notes.length}`);
          if (JSON.stringify({ ...a, onEnterApplied: true }) !== JSON.stringify(b))
            bad.push(`${s.id} ${kind}: o save restaurado difere do original`);
          trips++;
          longest = Math.max(longest, code.length);
        }
      });
      console.log(`[T07 ${id}] saves: ${trips} idas e voltas; código mais longo ${longest} caracteres`);
      expect(bad.slice(0, 10)).toEqual([]);
      expect(trips).toBeGreaterThan(0);
    });
  }
});
