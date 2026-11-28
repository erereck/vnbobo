// @vitest-environment node
/**
 * E10 — BIBLIOTECA DE ANIMAÇÕES (`src/animation/presets.ts`): para os 14 presets que cobrem 97,5 % dos
 * efeitos dos jogos (e os básicos a mais), o efeito CRIADO no editor = o efeito como o PowerPoint grava
 * (a estrutura que o importador produz do XML), conferido pelo AMOSTRADOR do runtime
 * (`compileTimeline` + `sampleTimeline`) em 5 instantes. No real (`skipIf`, cópia): TODO efeito
 * importado de um preset da biblioteca é reconhecido e, refeito pelo modelo com os parâmetros lidos, dá
 * o mesmo estado amostrado; o resto é "Personalizada".
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Effect, Project, SectionFile, ShapeObject, Slide } from '@vnbobo/format';
import { compileTimeline, sampleTimeline } from '@vnbobo/runtime/core';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createEffect,
  effectLabel,
  GALLERY,
  galleryItem,
  galleryItemOf,
  matchPreset,
  PRESETS,
  reversePath,
  sameValue,
} from '../src/animation/presets.ts';
import { flattenSequence, MAIN_SEQ, spanFor } from '../src/animation/timing.ts';
import { runCommand, type CommandContext } from '../src/doc/command.ts';
import {
  addAnimation,
  setAnimationOptions,
  setAnimationTiming,
  type AnimationTimingArgs,
} from '../src/doc/commands/animation.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const set = (to: 'visible' | 'hidden', delay = 0) =>
  ({ type: 'set', attr: 'style.visibility', delay, dur: 1, fill: 'hold', to }) as const;
const kf = (a: number | string, b: number | string) => [
  { t: 0, value: a },
  { t: 1, value: b },
];
const an = (attr: string, a: number | string, b: number | string, dur: number, hold: boolean, additive = false) => ({
  type: 'anim' as const,
  attr,
  calc: 'lin' as const,
  delay: 0,
  dur,
  ...(hold ? { fill: 'hold' as const } : {}),
  ...(additive ? { additive: 'base' as const } : {}),
  keyframes: kf(a, b),
  valueType: 'num' as const,
});
const fx = (filter: string, transition: 'in' | 'out', dur: number) => ({
  type: 'animEffect' as const,
  delay: 0,
  dur,
  filter,
  transition,
});

/**
 * Como o PowerPoint GRAVA cada preset (a estrutura que o importador tira do XML — preset genérico do
 * Office, não conteúdo dos jogos): o item da galeria que deve reproduzi-lo e os parâmetros.
 */
const POWERPOINT: {
  item: string;
  params?: Record<string, unknown>;
  effect: Omit<Effect, 'target' | 'start' | 'delay'>;
}[] = [
  {
    item: 'entr.typewriter',
    effect: {
      class: 'entr',
      presetId: 23,
      presetSubtype: 16,
      iterate: { type: 'letter', interval: { fraction: 0.1 } },
      behaviors: [set('visible'), an('ppt_w', 0, '#ppt_w', 100, true), an('ppt_h', 0, '#ppt_h', 100, true)],
    },
  },
  {
    item: 'entr.fade',
    params: { dur: 1250 },
    effect: { class: 'entr', presetId: 10, presetSubtype: 0, behaviors: [set('visible'), fx('fade', 'in', 1250)] },
  },
  {
    item: 'entr.expand',
    params: { dur: 250 },
    effect: {
      class: 'entr',
      presetId: 55,
      presetSubtype: 0,
      behaviors: [
        set('visible'),
        an('ppt_w', '#ppt_w*0.70', '#ppt_w', 250, true),
        an('ppt_h', '#ppt_h', '#ppt_h', 250, true),
        fx('fade', 'in', 250),
      ],
    },
  },
  {
    item: 'entr.flyIn',
    params: { subtype: 8 },
    effect: {
      class: 'entr',
      presetId: 2,
      presetSubtype: 8,
      decel: 1,
      behaviors: [
        set('visible'),
        an('ppt_x', '0-#ppt_w/2', '#ppt_x', 500, true, true),
        an('ppt_y', '#ppt_y', '#ppt_y', 500, true, true),
      ],
    },
  },
  {
    item: 'exit.flyOut',
    params: { subtype: 1, dur: 250 },
    effect: {
      class: 'exit',
      presetId: 2,
      presetSubtype: 1,
      behaviors: [
        an('ppt_x', 'ppt_x', 'ppt_x', 250, false, true),
        an('ppt_y', 'ppt_y', '0-ppt_h/2', 250, false, true),
        set('hidden', 249),
      ],
    },
  },
  {
    item: 'exit.fade',
    params: { dur: 250 },
    effect: { class: 'exit', presetId: 10, presetSubtype: 0, behaviors: [fx('fade', 'out', 250), set('hidden', 249)] },
  },
  {
    item: 'emph.spin',
    params: { dur: 5000 },
    effect: {
      class: 'emph',
      presetId: 8,
      presetSubtype: 0,
      repeat: 'indefinite',
      behaviors: [{ type: 'animRot', by: 360, delay: 0, dur: 5000, fill: 'hold' }],
    },
  },
  {
    item: 'exit.compress',
    effect: {
      class: 'exit',
      presetId: 50,
      presetSubtype: 0,
      accel: 1,
      behaviors: [
        an('ppt_w', 'ppt_w', 'ppt_w+.3', 750, false),
        an('ppt_h', 'ppt_h', 'ppt_h', 750, false),
        fx('fade', 'out', 750),
        set('hidden', 749),
      ],
    },
  },
  {
    item: 'entr.spinner',
    effect: {
      class: 'entr',
      presetId: 49,
      presetSubtype: 0,
      decel: 1,
      behaviors: [
        set('visible'),
        an('ppt_w', 0, '#ppt_w', 750, true),
        an('ppt_h', 0, '#ppt_h', 750, true),
        an('style.rotation', 360, 0, 750, true),
        fx('fade', 'in', 750),
      ],
    },
  },
  {
    item: 'exit.spinner',
    effect: {
      class: 'exit',
      presetId: 49,
      presetSubtype: 0,
      accel: 1,
      behaviors: [
        an('ppt_w', 'ppt_w', 0, 750, false),
        an('ppt_h', 'ppt_h', 0, 750, false),
        an('style.rotation', 0, 360, 750, false),
        fx('fade', 'out', 750),
        set('hidden', 749),
      ],
    },
  },
  {
    item: 'emph.teeter',
    effect: {
      class: 'emph',
      presetId: 32,
      presetSubtype: 0,
      behaviors: [
        { type: 'animRot', by: 2, delay: 0, dur: 100, fill: 'hold' },
        { type: 'animRot', by: -4, delay: 200, dur: 200, fill: 'hold' },
        { type: 'animRot', by: 4, delay: 400, dur: 200, fill: 'hold' },
        { type: 'animRot', by: -4, delay: 600, dur: 200, fill: 'hold' },
        { type: 'animRot', by: 2, delay: 800, dur: 200, fill: 'hold' },
      ],
    },
  },
  {
    item: 'entr.wipe',
    params: { subtype: 8 },
    effect: { class: 'entr', presetId: 22, presetSubtype: 8, behaviors: [set('visible'), fx('wipe(left)', 'in', 500)] },
  },
  {
    item: 'media.play',
    effect: {
      class: 'media',
      presetId: 1,
      presetSubtype: 0,
      behaviors: [{ type: 'cmd', cmd: 'playFrom(0.0)', cmdType: 'call', delay: 0, dur: 1, fill: 'hold' }],
    },
  },
  {
    item: 'path.63',
    effect: {
      class: 'path',
      presetId: 63,
      presetSubtype: 0,
      accel: 0.5,
      decel: 0.5,
      behaviors: [
        {
          type: 'animMotion',
          delay: 0,
          dur: 2000,
          fill: 'hold',
          origin: 'layout',
          path: 'M 0 0 L 0.25 0',
          pathEditMode: 'relative',
        },
      ],
    },
  },
];

const shape = (id: string, t?: string): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x: 120,
  y: 80,
  w: 300,
  h: 90,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#3366FF' },
  ...(t
    ? {
        text: {
          insets: { l: 0, t: 0, r: 0, b: 0 },
          anchor: 't' as const,
          wrap: true,
          autofit: 'none' as const,
          paragraphs: [{ runs: [{ text: t, font: 'Arial', size: 20, color: '#000000' }] }],
        },
      }
    : {}),
});

const SLIDE: Slide = {
  id: 's.s1',
  hidden: false,
  background: { type: 'solid', color: '#FFFFFF' },
  objects: [
    shape('s.s1/2', 'Uma fala de teste'),
    {
      id: 's.s1/3',
      name: 'Som',
      kind: 'media',
      x: 0,
      y: 0,
      w: 20,
      h: 20,
      media: { asset: 'a1a1a1a1a1a1a1a1', type: 'audio' },
    },
  ],
  advance: { onClick: false },
};

/** Geometria fixa por chave (a mesma para os dois efeitos comparados). */
function geometry(key: string): { x: number; y: number; w: number; h: number } {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { x: 100 + (h % 97), y: 60 + (h % 53), w: 40 + (h % 200), h: 20 + (h % 60) };
}

/** Estado amostrado do efeito sozinho no slide, nos instantes dados. */
function sampled(slide: Slide, e: Effect, times: readonly number[]): unknown[] {
  const s: Slide = { ...slide, timeline: { main: [{ trigger: 'auto', effects: [{ ...e, delay: 0 }] }] } };
  const tl = compileTimeline(s, () => null);
  const triggers = { started: new Map([['main:0', 0]]) };
  return times.map((t) => [...sampleTimeline(tl, t, triggers, geometry, { w: 960, h: 540 }).visuals.entries()]);
}

/** 5 instantes: início, ¼, ½, ¾ e depois do fim (uma volta, se repetir). */
function instants(slide: Slide, e: Effect): number[] {
  const d = Math.max(1, spanFor(slide)(e));
  return [0, d * 0.25, d * 0.5, d * 0.75, d + 50];
}

describe('presets × como o PowerPoint grava (amostrador do runtime, 5 instantes)', () => {
  // os 14 itens: os 13 presets da contagem que a galeria cria + as Linhas (path.63) no lugar da
  // Trajetória PERSONALIZADA (`path:0` — o editor não desenha caminho livre; pendência E14/F6)
  it('cobre os 13 presets da contagem + Linhas e cada um reconhece o próprio efeito', () => {
    const keys = new Set(POWERPOINT.map((p) => galleryItem(p.item)?.preset.key));
    for (const k of ['entr.zoom', 'entr.fade', 'entr.expand', 'entr.flyIn', 'exit.flyOut', 'exit.fade', 'emph.spin']) {
      expect(keys.has(k), k).toBe(true);
    }
    expect(keys.size).toBe(14);
  });

  for (const p of POWERPOINT) {
    it(`${p.item}: criado no editor = gravado pelo PowerPoint`, () => {
      const target = { object: p.item.startsWith('media') ? 's.s1/3' : 's.s1/2' };
      const imported: Effect = { ...p.effect, target, start: 'with', delay: 0 } as Effect;
      const g = galleryItem(p.item);
      expect(g).not.toBeNull();
      const created: Effect = {
        ...createEffect(target, g!, p.params as never),
        start: 'with',
        delay: 0,
        // o nível de EFEITO (Repetir, Suavizar…) é do Painel de Animação, não do preset
        ...(p.effect.repeat ? { repeat: p.effect.repeat } : {}),
        ...(p.effect.accel !== undefined ? { accel: p.effect.accel } : {}),
        ...(p.effect.decel !== undefined ? { decel: p.effect.decel } : {}),
      };
      // estrutura: o reconhecimento casa os dois com o mesmo preset
      expect(matchPreset(imported)?.preset.key).toBe(g!.preset.key);
      expect(matchPreset(created)?.preset.key).toBe(g!.preset.key);
      expect(created.behaviors).toEqual(imported.behaviors);
      // comportamento: o amostrador do runtime dá o MESMO estado em 5 instantes
      expect(sampled(SLIDE, created, instants(SLIDE, imported))).toEqual(
        sampled(SLIDE, imported, instants(SLIDE, imported)),
      );
      expect(galleryItemOf(imported)?.id).toBe(p.item.startsWith('path') ? 'path.63' : p.item);
    });
  }

  it('efeito sem modelo = Personalizada (só tempo/ordem)', () => {
    const e: Effect = {
      target: { object: 's.s1/2' },
      class: 'emph',
      presetId: 26,
      start: 'with',
      delay: 0,
      behaviors: [{ type: 'animScale', by: [1.05, 1.05], autoReverse: true, delay: 0, dur: 375, fill: 'hold' }],
    };
    expect(matchPreset(e)).toBeNull();
    expect(effectLabel(e)).toBe('Personalizada');
    expect(
      effectLabel({ ...(createEffect(e.target, galleryItem('entr.typewriter')!) as Effect), start: 'with', delay: 0 }),
    ).toBe('Zoom (por letra)');
  });

  it('a galeria só tem itens que se reconhecem de volta', () => {
    for (const g of GALLERY) {
      const e = { ...createEffect({ object: 's.s1/2' }, g), start: 'with', delay: 0 } as Effect;
      expect(matchPreset(e)?.preset.key, g.id).toBe(g.preset.key);
    }
    expect(PRESETS.length).toBeGreaterThanOrEqual(19);
  });

  it('inverter o sentido da trajetória (M/L/C/Z absolutos)', () => {
    expect(reversePath('M 0 0 L 0.25 0')).toBe('M 0.25 0 L 0 0');
    expect(reversePath('M 0 0 C 0.1 0 0.2 0.1 0.3 0.3 L 0.5 0.5')).toBe('M 0.5 0.5 L 0.3 0.3 C 0.2 0.1 0.1 0 0 0');
    expect(reversePath(reversePath('M 0 0 C 0.1 0 0.2 0.1 0.3 0.3 Z')!)).toBe('M 0 0 C 0.1 0 0.2 0.1 0.3 0.3 Z');
    expect(reversePath('m 0 0 l 1 1')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Real: todo efeito importado de um preset da biblioteca
// ---------------------------------------------------------------------------

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const HAS_GAMES = GAMES.every((g) => existsSync(join(LOCAL_PROJECTS, g, 'project.json')));
let tmp: string | null = null;
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

const games = new Map<string, { project: Project; sections: SectionFile[] }>();

/** O jogo lido de uma CÓPIA (uma vez por jogo). */
function gameOf(game: string): { project: Project; sections: SectionFile[] } {
  const hit = games.get(game);
  if (hit) return hit;
  if (!tmp) tmp = mkdtempSync(join(tmpdir(), 'vnbobo-e10-presets-'));
  const dir = join(tmp, game);
  cpSync(join(LOCAL_PROJECTS, game, 'project.json'), join(dir, 'project.json'));
  cpSync(join(LOCAL_PROJECTS, game, 'chapters'), join(dir, 'chapters'), { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  const out = { project, sections };
  games.set(game, out);
  return out;
}

const slidesOf = (game: string): Slide[] => gameOf(game).sections.flatMap((s) => s.slides);

/**
 * Os presets da contagem (`classe:presetId`) — 97,5 % dos efeitos dos jogos. O 14º, `path:0`, é a
 * Trajetória PERSONALIZADA (caminho livre): o editor só CRIA as Linhas (42/35/63/64); desenhar uma
 * personalizada fica na pendência (E14/F6). Os 13 outros + as Linhas se criam pela galeria.
 */
const FOURTEEN = [
  'entr:23',
  'entr:10',
  'entr:55',
  'entr:2',
  'exit:2',
  'exit:10',
  'emph:8',
  'exit:50',
  'entr:49',
  'exit:49',
  'emph:32',
  'entr:22',
  'media:1',
  'path:0',
] as const;

describe.skipIf(!HAS_GAMES)(
  '3 jogos reais (cópia): efeitos importados × modelo do editor',
  { timeout: 300_000 },
  () => {
    it('todo efeito dos presets da biblioteca é reconhecido e o modelo dá o mesmo estado amostrado', () => {
      const per = new Map<string, { total: number; matched: number }>();
      let total = 0;
      let matched = 0;
      const bad: string[] = [];
      for (const game of GAMES) {
        for (const slide of slidesOf(game)) {
          const tl = slide.timeline;
          if (!tl) continue;
          for (const g of [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)]) {
            for (const e of g.effects) {
              total++;
              const key = `${e.class}:${e.presetId ?? 0}`;
              const row = per.get(key) ?? { total: 0, matched: 0 };
              row.total++;
              per.set(key, row);
              const m = matchPreset(e);
              if (!m) continue;
              matched++;
              row.matched++;
              // refeito pelo modelo com os parâmetros lidos (o nível de efeito fica igual)
              const remade: Effect = { ...e, behaviors: m.preset.build(m.params) };
              const times = instants(slide, e);
              const a = JSON.stringify(sampled(slide, remade, times));
              const b = JSON.stringify(sampled(slide, e, times));
              if (a !== b && bad.length < 5) bad.push(`${slide.id} ${key}`);
            }
          }
        }
      }
      const fourteen = FOURTEEN;
      const inFourteen = fourteen.reduce((n, k) => n + (per.get(k)?.total ?? 0), 0);
      const matchedFourteen = fourteen.reduce((n, k) => n + (per.get(k)?.matched ?? 0), 0);
      console.log(
        `[E10] presets: ${matched}/${total} efeitos reconhecidos (${((100 * matched) / total).toFixed(1)} %); ` +
          `os 14 da contagem: ${matchedFourteen}/${inFourteen} (${((100 * inFourteen) / total).toFixed(1)} % dos efeitos); ` +
          `Personalizada: ${[...per]
            .filter(([, r]) => r.matched < r.total)
            .map(([k, r]) => `${k}×${r.total - r.matched}`)
            .join(' ')}`,
      );
      expect(bad).toEqual([]);
      expect(matchedFourteen).toBe(inFourteen);
      expect(inFourteen / total).toBeGreaterThan(0.97);
    });

    /**
     * Não tautológico (o de cima refaz pelo próprio `read` do modelo): o efeito real é RECRIADO pelos
     * COMANDOS do editor, como a pessoa faria — galeria (troca no lugar, pela seleção do painel) →
     * Opções de Efeito (direção, graus, Animar texto, inverter) → Intervalo (Duração, Suavizar) — e tem
     * de sair com os MESMOS comportamentos e o mesmo estado no amostrador em 5 instantes. Até 40 efeitos
     * por preset, nos 3 jogos; `path:0` (Trajetória personalizada) não tem item na galeria.
     */
    it('os presets da contagem recriados PELOS COMANDOS (galeria → Opções → Intervalo) = o efeito importado', () => {
      const PER_KEY = 40;
      const tried = new Map<string, { tried: number; same: number }>();
      const bad: string[] = [];
      const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
      for (const game of GAMES) {
        const { project, sections } = gameOf(game);
        const base = createDoc(project, sections);
        for (const slide of sections.flatMap((s) => s.slides)) {
          const main = flattenSequence(slide.timeline, MAIN_SEQ);
          for (const f of main) {
            const e = f.effect;
            const key = `${e.class}:${e.presetId ?? 0}`;
            const m = matchPreset(e);
            const g = galleryItemOf(e);
            if (!m || !g || !(FOURTEEN as readonly string[]).includes(key)) continue;
            const row = tried.get(key) ?? { tried: 0, same: 0 };
            if (row.tried >= PER_KEY) continue;
            row.tried++;
            tried.set(key, row);
            const refs = [f.ref];
            const at = (d: EditorDoc): Effect =>
              flattenSequence(viewSlide(d, slide.id)?.timeline, MAIN_SEQ)[f.ref.index]!.effect;
            try {
              let doc = runCommand(base, addAnimation, { slide: slide.id, objects: [], item: g.id, refs }, ctx()).doc;
              const cur = matchPreset(at(doc));
              if (m.params.subtype !== undefined && m.preset.directions && cur?.params.subtype !== m.params.subtype) {
                doc = runCommand(
                  doc,
                  setAnimationOptions,
                  { slide: slide.id, refs, subtype: m.params.subtype },
                  ctx(),
                ).doc;
              }
              if (m.params.amount !== undefined && cur?.params.amount !== m.params.amount) {
                doc = runCommand(
                  doc,
                  setAnimationOptions,
                  { slide: slide.id, refs, amount: m.params.amount },
                  ctx(),
                ).doc;
              }
              if (m.params.path !== undefined && matchPreset(at(doc))?.params.path !== m.params.path) {
                doc = runCommand(doc, setAnimationOptions, { slide: slide.id, refs, reversePath: true }, ctx()).doc;
              }
              if (!sameValue(at(doc).iterate ?? null, e.iterate ?? null)) {
                doc = runCommand(
                  doc,
                  setAnimationOptions,
                  { slide: slide.id, refs, iterate: e.iterate ?? null },
                  ctx(),
                ).doc;
              }
              const timing: Omit<AnimationTimingArgs, 'slide' | 'refs'> = { accel: e.accel ?? 0, decel: e.decel ?? 0 };
              doc = runCommand(
                doc,
                setAnimationTiming,
                { slide: slide.id, refs, ...timing, ...(m.preset.fixedDur ? {} : { duration: m.params.dur }) },
                ctx(),
              ).doc;
              const made = at(doc);
              const same =
                sameValue(made.behaviors, e.behaviors) &&
                made.class === e.class &&
                (made.presetId ?? 0) === (e.presetId ?? 0) &&
                (made.presetSubtype ?? 0) === (e.presetSubtype ?? 0) &&
                sameValue(made.iterate ?? null, e.iterate ?? null) &&
                (made.accel ?? 0) === (e.accel ?? 0) &&
                (made.decel ?? 0) === (e.decel ?? 0) &&
                made.start === e.start;
              const times = instants(slide, e);
              const sampledSame =
                JSON.stringify(sampled(slide, made, times)) === JSON.stringify(sampled(slide, e, times));
              if (same && sampledSame) row.same++;
              else if (bad.length < 5) bad.push(`${slide.id} ${key} (estrutura ${same}, amostrador ${sampledSame})`);
            } catch (err) {
              if (bad.length < 5) bad.push(`${slide.id} ${key}: ${(err as Error).message}`);
            }
          }
        }
      }
      const all = [...tried.values()].reduce((a, r) => ({ tried: a.tried + r.tried, same: a.same + r.same }), {
        tried: 0,
        same: 0,
      });
      console.log(
        `[E10] recriados pelos comandos: ${all.same}/${all.tried} efeitos de ${tried.size} presets — ` +
          [...tried].map(([k, r]) => `${k} ${r.same}/${r.tried}`).join(', '),
      );
      expect(bad).toEqual([]);
      expect(all.same).toBe(all.tried);
      // os 13 da contagem que a galeria cria (path:0 = personalizada, não se cria)
      expect(tried.size).toBe(13);
      expect(tried.has('path:0')).toBe(false);
    });
  },
);
