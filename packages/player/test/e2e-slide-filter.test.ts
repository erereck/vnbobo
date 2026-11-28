// @vitest-environment node
/**
 * Filtro do Slide ao vivo (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2.3) no MICROSOFT EDGE, build de
 * produção do player, Android emulado (800×360, toque, CPU 4× mais lenta pelo CDP). Projeto SINTÉTICO (cópia da
 * fixture `minimal` + slides gerados aqui: céu em degradê, formas coloridas, um "sprite" e a caixa de fala `ui`):
 *
 * - os 14 presets aparecem (contêiner `nv-filter` com o `filter:` do preset, camadas, caixa de fala FORA), print de
 *   cada um (`local/.cache/efx/e2e-filtro/`, privado — sem `local/`, a pasta temporária);
 * - a textura da granulação carrega de verdade (a `background-image` em data: URL é aceita pelo Edge);
 * - granulação animada só com movimento permitido: com `prefers-reduced-motion` a animação para (`animationName`);
 * - transição Esmaecer de um slide sem filtro para um com filtro e Morph entre dois slides filtrados: luminância média
 *   do palco amostrada durante a troca SEM saltos fora do caminho (sem piscar);
 * - quadros por segundo numa cena com animação (o sprite andando a cada quadro, como o amostrador do runtime) sem
 *   filtro, com filtro sem granulação, com granulação animada e com granulação parada — impresso e no JSON.
 * Pulado se o Edge não estiver instalado. Porta própria (5943).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  SLIDE_FILTER_PRESETS,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
  type SlideFilter,
} from '@vnbobo/format';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  waitReady,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const FIXTURE_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
const OUT = existsSync(join(REPO_ROOT, 'local'))
  ? join(REPO_ROOT, 'local', '.cache', 'efx', 'e2e-filtro')
  : mkdtempSync(join(tmpdir(), 'vnbobo-e2e-filtro-'));
const PORT = 5943;

let browser: Browser | null = null;
let served: Served | null = null;
let projectDir = '';
const report: Record<string, unknown> = {};

const sid = (n: number): string => `demo.s${n}`;
const BASE = 300; // s300 = sem filtro; s301… = os presets; s320/s321 = Morph

function circle(slide: string, k: number, x: number, y: number, color: string, name = `Bola ${k}`): SceneObject {
  return {
    id: `${slide}/${k}`,
    name,
    kind: 'shape',
    x,
    y,
    w: 120,
    h: 120,
    geometry: { preset: 'ellipse' },
    fill: { type: 'solid', color },
  } as SceneObject;
}

function scene(id: string, filter?: SlideFilter, extra: Partial<Slide> = {}, spriteX = 420): Slide {
  const box = JSON.parse(readFileSync(join(FIXTURE_DIR, 'chapters/demo/main.json'), 'utf8')).slides[1].objects[0];
  return {
    id,
    hidden: false,
    background: {
      type: 'gradient',
      kind: 'linear',
      angle: 90,
      stops: [
        { pos: 0, color: '#2B5CB8' },
        { pos: 0.55, color: '#F7B267' },
        { pos: 1, color: '#3E8E41' },
      ],
    },
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    objects: [
      circle(id, 2, 60, 60, '#E63946'),
      circle(id, 3, 230, 140, '#FFD166'),
      circle(id, 4, 620, 70, '#06D6A0'),
      circle(id, 5, 780, 180, '#118AB2'),
      circle(id, 6, spriteX, 200, '#FFFFFF', 'Sprite'),
      { ...box, id: `${id}/9`, ui: true },
    ],
    ...(filter ? { filter } : {}),
    ...extra,
  } as Slide;
}

function makeProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-efx-filter-'));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const secPath = join(dir, 'chapters/demo/main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8')) as SectionFile;
  const list = (p.chapters[0] as Project['chapters'][number]).sections[0]?.slides as string[];
  const add = (s: Slide): void => {
    list.push(s.id);
    sec.slides.push(s);
  };
  add(scene(sid(BASE)));
  SLIDE_FILTER_PRESETS.forEach((pr, i) =>
    add(
      scene(
        sid(BASE + 1 + i),
        { preset: pr.id },
        i === 0 ? { transition: { type: 'fade', ms: 1500, msSource: 'explicit' } } : {},
      ),
    ),
  );
  // Morph: sprite muda de lugar, filtros diferentes (Memória → Noite)
  add(scene(sid(320), { preset: 'memory' }, {}, 100));
  add(scene(sid(321), { preset: 'night' }, { transition: { type: 'morph', ms: 1500, msSource: 'explicit' } }, 760));
  // Morph saindo do filtro: Memória → sem filtro (fim de flashback)
  add(scene(sid(322), { preset: 'memory' }, {}, 100));
  add(scene(sid(323), undefined, { transition: { type: 'morph', ms: 2000, msSource: 'explicit' } }, 760));
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(secPath, JSON.stringify(sec));
  return dir;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  mkdirSync(OUT, { recursive: true });
  const playerDir = await buildPlayerOnce();
  projectDir = makeProject();
  served = await serveProject({ projectDir, playerDir, port: PORT });
}, 300_000);

afterAll(async () => {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await served?.close();
  if (projectDir) rmSync(projectDir, { recursive: true, force: true });
}, 60_000);

async function open(ctx: BrowserContext, slide: string): Promise<{ page: Page; log: ReturnType<typeof watchPage> }> {
  const page = await ctx.newPage();
  const log = watchPage(page);
  await page.goto(`${served?.url}?slide=${slide}&seed=efx`);
  await waitReady(page);
  await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
  await waitSlide(page, slide);
  return { page, log };
}

/** Luminância média do palco (print do retângulo do palco). */
async function luma(page: Page): Promise<number> {
  const buf = await page.screenshot({ clip: { x: 80, y: 20, width: 640, height: 320 } });
  const st = await sharp(buf).greyscale().stats();
  return st.channels[0]?.mean ?? 0;
}

/** Cor média (R,G,B) de um quadradinho 6×6 do print em torno de (x, y). */
async function rgbAt(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const buf = await page.screenshot({ clip: { x: x - 3, y: y - 3, width: 6, height: 6 } });
  const st = await sharp(buf).stats();
  return [0, 1, 2].map((i) => Math.round(st.channels[i]?.mean ?? 0)) as [number, number, number];
}

/** Amostra a luminância enquanto `during` corre; devolve as amostras. */
async function sampleWhile(page: Page, during: Promise<unknown>): Promise<number[]> {
  const out: number[] = [];
  let done = false;
  void during.then(() => (done = true));
  while (!done && out.length < 60) out.push(await luma(page));
  return out;
}

/** Quadros por segundo com o sprite andando a cada quadro (JS por quadro, como o amostrador do runtime). */
async function fps(page: Page, ms = 3000): Promise<{ fps: number; long: number; worstMs: number }> {
  return page.evaluate(async (dur) => {
    const sprite = [...document.querySelectorAll<HTMLElement>('.nv-slide .nv-o')].find((e) =>
      (e.dataset['nvId'] ?? '').endsWith('/6'),
    );
    let frames = 0;
    let long = 0;
    let worst = 0;
    const t0 = performance.now();
    let last = t0;
    await new Promise<void>((done) => {
      const tick = (t: number): void => {
        frames++;
        const dt = t - last;
        if (dt > 50) long++;
        worst = Math.max(worst, dt);
        last = t;
        if (sprite) sprite.style.translate = `${Math.round(Math.sin((t - t0) / 300) * 200)}px 0px`;
        if (t - t0 < dur) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    if (sprite) sprite.style.translate = '';
    return { fps: Math.round((frames * 1000 * 10) / (performance.now() - t0)) / 10, long, worstMs: Math.round(worst) };
  }, ms);
}

describe('Filtro do Slide no player (Edge, Android emulado)', () => {
  it('os 14 presets: contêiner, camadas, caixa de fala fora e textura da granulação carregada (prints)', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await androidContext(browser);
    const { page, log } = await open(ctx, sid(BASE));
    await page.screenshot({ path: join(OUT, `player-00-sem-filtro.png`) });
    const seen: Record<string, unknown> = {};
    for (let i = 0; i < SLIDE_FILTER_PRESETS.length; i++) {
      const pr = SLIDE_FILTER_PRESETS[i] as (typeof SLIDE_FILTER_PRESETS)[number];
      const id = sid(BASE + 1 + i);
      await page.evaluate((s) => window.__vnbobo?.goto(s), id);
      await waitSlide(page, id);
      await page.waitForTimeout(250);
      const info = await page.evaluate((s) => {
        const root = document.querySelector<HTMLElement>(`.nv-slide[data-nv-slide="${s}"]`);
        const box = root?.querySelector<HTMLElement>(':scope > .nv-filter');
        const speech = [...(root?.querySelectorAll<HTMLElement>('.nv-o') ?? [])].find((e) =>
          (e.dataset['nvId'] ?? '').endsWith('/9'),
        );
        const grain = root?.querySelector<HTMLElement>('.nv-fl-grain');
        return {
          filter: box ? getComputedStyle(box).filter : null,
          inside: box?.children.length ?? 0,
          speechOutside: !!speech && speech.parentElement === root,
          layers: [...(root?.querySelectorAll<HTMLElement>('[data-nv-filter-layer]') ?? [])].map(
            (l) => l.dataset['nvFilterLayer'],
          ),
          grainImage: grain ? getComputedStyle(grain).backgroundImage.slice(0, 40) : null,
          grainAnim: grain ? getComputedStyle(grain).animationName : null,
        };
      }, id);
      seen[pr.id] = info;
      expect(info.filter, pr.id).toMatch(/^brightness\(/);
      expect(info.speechOutside, pr.id).toBe(true);
      expect(info.inside, pr.id).toBeGreaterThanOrEqual(6); // fundo + 5 formas
      if (info.layers.includes('grain')) expect(info.grainImage, pr.id).toContain('url("data:image/svg+xml');
      await page.screenshot({ path: join(OUT, `player-${String(i + 1).padStart(2, '0')}-${pr.id}.png`) });
    }
    report['presets'] = seen;
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
    await ctx.close();
  }, 180_000);

  it('granulação animada para com prefers-reduced-motion', async (t) => {
    if (!browser || !served) return t.skip();
    const horror = sid(BASE + 1 + SLIDE_FILTER_PRESETS.findIndex((p) => p.id === 'horror'));
    const ctx = await androidContext(browser);
    const { page } = await open(ctx, horror);
    const anim = () =>
      page.evaluate(() => getComputedStyle(document.querySelector('.nv-fl-grain') as Element).animationName);
    expect(await anim()).toBe('nv-fl-grain');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await anim()).toBe('none');
    report['reducedMotion'] = 'animationName nv-fl-grain → none';
    await ctx.close();
  }, 60_000);

  it('Esmaecer (sem filtro → Memória) e Morph (Memória → Noite) sem piscar', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await androidContext(browser);
    const runs: Record<string, number[]> = {};
    for (const [name, from, to] of [
      ['fade', sid(BASE), sid(BASE + 1)],
      ['morph', sid(320), sid(321)],
    ] as const) {
      const { page } = await open(ctx, from);
      await page.waitForTimeout(300);
      const before = await luma(page);
      const p = page
        .evaluate(() => window.__vnbobo?.freePoint?.() ?? null)
        .then(async (pt) => {
          if (pt) await page.touchscreen.tap(pt.x, pt.y);
          await waitSlide(page, to);
          await page.waitForTimeout(1700);
        });
      const samples = await sampleWhile(page, p);
      await p;
      const after = await luma(page);
      runs[name] = [before, ...samples.map((v) => Math.round(v * 10) / 10), after];
      const lo = Math.min(before, after) - 6;
      const hi = Math.max(before, after) + 6;
      const out = samples.filter((v) => v < lo || v > hi);
      expect(out, `${name}: amostras fora do caminho ${before.toFixed(1)} → ${after.toFixed(1)}`).toEqual([]);
      await page.close();
    }
    report['transitions'] = runs;
    await ctx.close();
  }, 120_000);

  it('Morph com filtro → sem filtro: o objeto do par sai do filtro aos poucos (sem salto no 1º quadro)', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await androidContext(browser);
    const from = sid(322);
    const to = sid(323);
    const { page } = await open(ctx, from);
    await page.waitForTimeout(300);
    // a Bola 2 (vermelha) está no mesmo lugar nos dois slides: o pixel do centro mostra só o filtro
    const c = await page.evaluate((s) => {
      const el = [...document.querySelectorAll<HTMLElement>(`.nv-slide[data-nv-slide="${s}"] .nv-o`)].find((e) =>
        (e.dataset['nvId'] ?? '').endsWith('/2'),
      );
      const r = el?.getBoundingClientRect();
      return r ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null;
    }, from);
    expect(c).not.toBeNull();
    const pt = c as { x: number; y: number };
    const before = await rgbAt(page, pt.x, pt.y);
    let done = false;
    const p = page
      .evaluate(() => window.__vnbobo?.freePoint?.() ?? null)
      .then(async (fp) => {
        if (fp) await page.touchscreen.tap(fp.x, fp.y);
        await waitSlide(page, to);
        await page.waitForTimeout(2200);
      })
      .then(() => (done = true));
    const reds: number[] = [];
    while (!done && reds.length < 80) reds.push((await rgbAt(page, pt.x, pt.y))[0]);
    await p;
    const after = await rgbAt(page, pt.x, pt.y);
    const path = [before[0], ...reds, after[0]];
    report['morphOut'] = { before, after, reds: path };
    const total = Math.abs(after[0] - before[0]);
    expect(total, 'o filtro Memória muda o vermelho').toBeGreaterThan(30);
    let worst = 0;
    for (let i = 1; i < path.length; i++) worst = Math.max(worst, Math.abs((path[i] ?? 0) - (path[i - 1] ?? 0)));
    // salto = o filtro saindo de uma vez; aos poucos = passos bem menores que a mudança toda
    expect(worst, `vermelho ${path.join(' → ')}`).toBeLessThan(total * 0.6);
    const lo = Math.min(before[0], after[0]) - 12;
    const hi = Math.max(before[0], after[0]) + 12;
    expect(reds.filter((v) => v < lo || v > hi)).toEqual([]);
    await ctx.close();
  }, 120_000);

  it('quadros por segundo numa cena com animação (CPU 4×, SEM o teto de 60 fps): sem filtro, com filtro, com granulação', async (t) => {
    if (!browser || !served) return t.skip();
    // O headless trava em 60 fps (vsync) e esconde o custo do filtro: um Edge à parte, sem vsync e sem limite de
    // quadros, mostra a vazão de verdade (a composição do filter/camadas entra no quadro). Sem ele, o de sempre.
    const { chromium } = await import('playwright-core');
    const uncapped = await chromium
      .launch({
        channel: 'msedge',
        headless: true,
        args: ['--disable-gpu-vsync', '--disable-frame-rate-limit', '--autoplay-policy=no-user-gesture-required'],
      })
      .catch(() => null);
    const ctx = await androidContext(uncapped ?? browser);
    report['fpsUncapped'] = !!uncapped;
    const idx = (id: string): string => sid(BASE + 1 + SLIDE_FILTER_PRESETS.findIndex((p) => p.id === id));
    const cases: [string, string, boolean][] = [
      ['sem filtro', sid(BASE), false],
      ['Memória (sépia, desfoque, vinheta)', idx('memory'), false],
      ['Noite (tom multiply, vinheta)', idx('night'), false],
      ['Terror (granulação ANIMADA)', idx('horror'), false],
      ['Terror (granulação parada: reduzir movimento)', idx('horror'), true],
      ['VHS (desfoque, linhas, granulação animada)', idx('vhs'), false],
    ];
    const out: Record<string, unknown> = {};
    for (const [label, slide, reduced] of cases) {
      const { page } = await open(ctx, slide);
      if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.waitForTimeout(400);
      const r1 = await fps(page);
      const r2 = await fps(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const best = r1.fps >= r2.fps ? r1 : r2;
      out[label] = { ...best, runs: [r1.fps, r2.fps] };
      console.log(`[filtro fps] ${label}: ${best.fps} fps, ${best.long} quadros > 50 ms, pior ${best.worstMs} ms`);
      await page.close();
    }
    report['fps'] = out;
    await ctx.close();
    await uncapped?.close();
    const none = (out['sem filtro'] as { fps: number }).fps;
    // o filtro não pode derrubar a cena: ≥ 60 % dos quadros da cena sem filtro em todos os casos
    for (const [k, v] of Object.entries(out)) expect((v as { fps: number }).fps, k).toBeGreaterThanOrEqual(none * 0.6);
  }, 240_000);
});
