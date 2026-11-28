/**
 * `@tremor` do palco no Edge (F8.03a, critério "tremor" do `docs/PLANO_F8.md`): um roteiro SINTÉTICO (ANA inventada,
 * imagens GERADAS por código: gradiente + ruído) vira projeto (`vnbobo roteiro --catalogar` + `vnbobo roteiro`), o
 * `vnbobo build` de produção gera o site e o player de verdade o joga no Microsoft Edge instalado (`channel: 'msedge'`;
 * pulado sem ele). O relógio do Playwright (`page.clock`) congela o tempo e anda o tremor quadro a quadro: em TODOS os
 * quadros do tremor (o pico incluído — conferido) as 4 bordas do palco mostram a arte (nenhuma faixa vazia), com e sem
 * tela cheia aberta; o fundo anda JUNTO com o personagem (mesmo deslocamento no DOM e nos pixels); a caixa de fala não
 * treme. Controle negativo: o mesmo projeto com a amplitude acima da sangria MOSTRA a faixa (o detector funciona).
 * Correção final da F8.03a (achado do verificador): com a tela cheia aberta, as bordas mostram SÓ a tela — sem `@fundo`
 * (antes: faixa preta de ~22 px no pico) e com ele (antes: o fundo ao lado da ilustração). As sementes têm faixas de
 * azul DISJUNTAS (fundo 111–150, personagem 151–190, tela 191–230), e o detector da tela separa os pixels dela dos do
 * fundo (conferido no repouso só com o fundo). Nada de jogo.
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSite, resolvePlayerDist } from '../src/commands/build.ts';
import { main } from '../src/index.ts';
import { vnboboPaths } from '../src/paths.ts';
import { locateProject } from '../src/project-dir.ts';
import { serveStatic, type RunningServer } from '../src/server.ts';
import { capture, makePng, tempRoot } from './roteiro-mundo.ts';

/**
 * O canal azul das imagens sintéticas (`makePng`: `(semente·37 + ruído 0..39) % 256`): fundo (3) 111–150, personagem
 * (11) 151–190, tela (19) 191–230 — faixas disjuntas; toda a arte tem azul ≥ 111 e o preto do slide, 0.
 */
const ART_BLUE_MIN = 100;
/** Entre o máximo do fundo (150) e o mínimo da tela (191): acima = pixel da TELA. */
const TELA_BLUE_MIN = 171;
const SEEDS = { fundo: 3, tela: 19, ana: 11 } as const;
const VIEWPORT = { width: 1200, height: 540 }; // palco 960×540 no meio, os botões do player nas faixas
const T0 = Date.parse('2026-10-26T12:00:00.000Z');

const VNR = [
  '@cena abertura',
  '@fundo fundo_a',
  '@entra ANA expr=neutra em=esquerda',
  'ANA: Bom dia.',
  '@tremor forte',
  '@espera 1500',
  '@tremor forte',
  'ANA: Tremeu de novo.',
  '@tela tela_a',
  '@tremor forte',
  '@espera 1500',
  '> Fim.',
  '',
].join('\n');

/** A tela cheia SEM `@fundo` atrás (o slide do tremor tem fundo preto): uma cena por arquivo. */
const VNR_TELA = [
  '@cena ilustra',
  '@tela tela_a',
  '> Uma ilustracao.',
  '@tremor forte',
  '@espera 1500',
  '> Tremeu.',
  '',
].join('\n');

interface Site {
  server: RunningServer;
  slides: string[];
  group: string;
}

interface Frame {
  t: number;
  dx: number;
  dy: number;
  /** Deslocamento (px) de cada objeto em relação ao repouso, pelo DOM. */
  moved: Record<string, { dx: number; dy: number }>;
  /** Pixels da borda (faixas de 2 px) que NÃO são arte. */
  empty: Edges;
  /** Pixels da borda (faixas de 2 px) que NÃO são a tela cheia (o fundo ou o preto do slide). */
  notTela: Edges;
  png: Buffer;
}

interface Edges {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const NONE: Edges = { left: 0, right: 0, top: 0, bottom: 0 };

let root = '';
let browser: Browser | null = null;
let site: Site | null = null;
let wide: Site | null = null;
const servers: RunningServer[] = [];

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

/** Os slides do projeto gerado (na ordem) e o grupo do palco (o alvo do tremor). */
function shape(project: string): { slides: string[]; group: string; shakes: string[] } {
  const p = readJson<Project>(join(project, 'project.json'));
  const all: Slide[] = [];
  for (const ch of p.chapters)
    for (const sec of ch.sections) all.push(...readJson<SectionFile>(join(project, sec.file)).slides);
  const shakes = all.filter((s) => s.timeline?.main.some((g) => g.effects.some((e) => e.intensity === 'shake')));
  const target = shakes[0]?.timeline?.main[0]?.effects[0]?.target;
  const group = target && 'object' in target ? (target.object as string) : '';
  return { slides: all.map((s) => s.id), group, shakes: shakes.map((s) => s.id) };
}

/** Amplitude do tremor multiplicada por `k` (o controle negativo: acima da sangria). */
function amplify(project: string, k: number): void {
  const p = readJson<Project>(join(project, 'project.json'));
  for (const ch of p.chapters)
    for (const sec of ch.sections) {
      const file = join(project, sec.file);
      const text = readFileSync(file, 'utf8').replace(
        /"#ppt_([xy])([+-])([\d.]+)"/g,
        (_m, a: string, s: string, v: string) => `"#ppt_${a}${s}${(Number(v) * k).toFixed(6)}"`,
      );
      writeFileSync(file, text);
    }
}

async function buildAndServe(project: string, out: string, cache: string, playerDist: string): Promise<RunningServer> {
  const loc = locateProject({ positionals: [], values: { dir: project, out, cache } }, { env: {} });
  const built = await buildSite(loc.id, {
    paths: loc.paths,
    ...(loc.out ? { out: loc.out } : {}),
    playerDist,
    projectArg: loc.commandArg,
    now: () => new Date(T0),
    engine: { version: '0.0.0' },
  });
  const server = await serveStatic(built.outDir, { port: 0, base: '/tremor/' });
  servers.push(server);
  return server;
}

type Hooks = {
  ready: Promise<void>;
  slide(): string | null;
  goto(s: string): Promise<void>;
  screen?(): string;
  tapToPlay?(): Promise<void>;
  toClient?(x: number, y: number): { x: number; y: number };
};
declare const window: { __vnbobo?: Hooks };
/** O pedaço do DOM que o teste lê dentro da página (a CLI compila sem os tipos do navegador). */
interface DomEl {
  readonly dataset: Record<string, string | undefined>;
  getBoundingClientRect(): { left: number; top: number; width: number };
}
declare const document: { querySelectorAll(selector: string): Iterable<DomEl> };

/** Abre o site no slide `from` (relógio do Playwright instalado e correndo). */
async function open(s: Site, from: string): Promise<Page> {
  const ctx = await (browser as Browser).newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  (page as Page & { errors: string[] }).errors = errors;
  await page.clock.install({ time: new Date(T0) });
  await page.goto(`${s.server.url}?slide=${encodeURIComponent(from)}`);
  await page.waitForFunction(() => !!window.__vnbobo?.ready, undefined, { polling: 50 });
  await page.evaluate(() => window.__vnbobo?.ready);
  if ((await page.evaluate(() => window.__vnbobo?.screen?.())) === 'tap')
    void page.evaluate(() => window.__vnbobo?.tapToPlay?.());
  await page.waitForFunction((id) => window.__vnbobo?.slide() === id, from, { polling: 50, timeout: 20_000 });
  return page;
}

/** Retângulos (px do cliente) dos objetos com nome, pelo `data-nv-name`. */
async function rects(page: Page): Promise<Record<string, { x: number; y: number }>> {
  return page.evaluate(() => {
    const out: Record<string, { x: number; y: number }> = {};
    for (const e of document.querySelectorAll('[data-nv-name]')) {
      const r = e.getBoundingClientRect();
      if (r.width > 0) out[e.dataset['nvName'] as string] = { x: r.left, y: r.top };
    }
    return out;
  });
}

/**
 * Pixels das faixas de 2 px de cada borda do palco (o recorte do print) cujo azul fica ABAIXO de `min`: com
 * `ART_BLUE_MIN`, os que não são arte; com `TELA_BLUE_MIN`, os que não são a tela cheia.
 */
async function borders(png: Buffer, min = ART_BLUE_MIN): Promise<Edges> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: c } = info;
  const below = (x: number, y: number): boolean => (data[(y * w + x) * c + 2] as number) < min;
  const out = { ...NONE };
  for (let y = 0; y < h; y++)
    for (const x of [0, 1]) {
      if (below(x, y)) out.left++;
      if (below(w - 1 - x, y)) out.right++;
    }
  for (let x = 0; x < w; x++)
    for (const y of [0, 1]) {
      if (below(x, y)) out.top++;
      if (below(x, h - 1 - y)) out.bottom++;
    }
  return out;
}

/**
 * Vai de `from` a `to` com o relógio PARADO e anda o tremor de 8 em 8 ms; um print do palco em cada quadro em que o
 * grupo mudou de lugar. `dx`/`dy` = deslocamento em relação ao REPOUSO (o palco depois do fim do tremor, `rest`).
 */
async function shakeFrames(
  s: Site,
  from: string,
  to: string,
): Promise<{ frames: Frame[]; rest: Buffer; errors: string[] }> {
  const page = await open(s, from);
  const stage = await page.evaluate(() => {
    const h = window.__vnbobo as Hooks;
    const a = (h.toClient as NonNullable<Hooks['toClient']>)(0, 0);
    const b = (h.toClient as NonNullable<Hooks['toClient']>)(960, 540);
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  });
  const now = await page.evaluate(() => performance.now());
  await page.clock.pauseAt(new Date(T0 + now + 200));
  void page.evaluate((id) => window.__vnbobo?.goto(id), to);
  // até o slide novo montar (o tremor começa na entrada)
  for (let i = 0; i < 200 && (await page.evaluate(() => window.__vnbobo?.slide())) !== to; i++)
    await page.clock.runFor(8);
  const raw: { t: number; r: Record<string, { x: number; y: number }>; png: Buffer }[] = [];
  let last = '';
  // 1,3 s de relógio: o "forte" dura 0,8 s
  for (let i = 0; i < 160; i++) {
    await page.clock.runFor(8);
    const r = await rects(page);
    const g = r['Palco'];
    if (!g) continue;
    const key = `${g.x.toFixed(2)},${g.y.toFixed(2)}`;
    if (key === last) continue;
    last = key;
    raw.push({ t: i * 8, r, png: await page.screenshot({ clip: stage }) });
  }
  // o repouso: o palco depois do fim do tremor
  const restRects = await rects(page);
  const rest = await page.screenshot({ clip: stage });
  const frames: Frame[] = [];
  for (const f of raw) {
    const moved: Frame['moved'] = {};
    for (const [n, p] of Object.entries(f.r)) {
      const p0 = restRects[n];
      if (p0) moved[n] = { dx: p.x - p0.x, dy: p.y - p0.y };
    }
    frames.push({
      t: f.t,
      dx: moved['Palco']?.dx ?? 0,
      dy: moved['Palco']?.dy ?? 0,
      moved,
      empty: await borders(f.png),
      notTela: await borders(f.png, TELA_BLUE_MIN),
      png: f.png,
    });
  }
  const errors = (page as Page & { errors: string[] }).errors;
  await page.context().close();
  return { frames, rest, errors };
}

/**
 * Deslocamento inteiro (dx, dy) que melhor leva o recorte `[x0, x1) × [y0, y1)` do print `a` (repouso) ao print `b`
 * (soma das diferenças absolutas): o quanto aquela parte da imagem andou, medido nos PIXELS.
 */
async function patchShift(
  a: Buffer,
  b: Buffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Promise<{ dx: number; dy: number }> {
  const ra = await sharp(a).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const rb = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = ra.info.width;
  const c = ra.info.channels;
  let best = { dx: 0, dy: 0 };
  let bestErr = Infinity;
  for (let sy = -12; sy <= 12; sy++)
    for (let sx = -30; sx <= 30; sx++) {
      let err = 0;
      for (let y = y0; y < y1; y += 2)
        for (let x = x0; x < x1; x += 2)
          for (let k = 0; k < 3; k++)
            err += Math.abs(
              (ra.data[(y * w + x) * c + k] as number) - (rb.data[((y + sy) * w + x + sx) * c + k] as number),
            );
      if (err < bestErr) {
        bestErr = err;
        best = { dx: sx, dy: sy };
      }
    }
  return best;
}

describe(
  'vnbobo roteiro — @tremor no Edge: sem faixa vazia na borda, o fundo anda com os personagens',
  { timeout: 600_000 },
  () => {
    beforeAll(async () => {
      try {
        const { chromium } = await import('playwright-core');
        browser = await chromium.launch({ channel: 'msedge', headless: true });
      } catch {
        browser = null;
        return;
      }
      root = tempRoot('tremor');
      const folder = join(root, 'roteiro');
      const img = join(folder, 'img');
      mkdirSync(img, { recursive: true });
      await makePng(join(img, 'fundo_a.png'), 960, 540, SEEDS.fundo);
      await makePng(join(img, 'tela_a.png'), 960, 540, SEEDS.tela);
      await makePng(join(img, 'ana_neutra.png'), 300, 500, SEEDS.ana, [40, 30, 220, 470]);
      writeFileSync(join(folder, 'a.vnr'), VNR);
      writeFileSync(join(folder, 'b.vnr'), VNR_TELA);
      const io = capture();
      expect(await main(['roteiro', folder, '--catalogar', img], io), io.text()).toBe(0);
      const project = join(root, 'projeto');
      expect(await main(['roteiro', folder, '--dir', project], io), io.text()).toBe(0);
      expect(io.text()).toContain('Verificar: 0 erro(s)');
      const playerDist = (await resolvePlayerDist(vnboboPaths(), () => {})).dir;
      const sh = shape(project);
      site = {
        server: await buildAndServe(project, join(root, 'site'), join(root, 'cache'), playerDist),
        slides: sh.slides,
        group: sh.group,
      };
      // o controle negativo: a mesma cena com a amplitude 2,5× (acima da sangria de 3 %)
      const big = join(root, 'projeto-amplo');
      cpSync(project, big, { recursive: true });
      amplify(big, 2.5);
      wide = {
        server: await buildAndServe(big, join(root, 'site-amplo'), join(root, 'cache'), playerDist),
        slides: sh.slides,
        group: sh.group,
      };
    }, 600_000);

    afterAll(async () => {
      // como nos outros testes do Edge: o close do navegador pode travar com a máquina disputada
      const capped = (p: Promise<unknown> | undefined): Promise<unknown> =>
        Promise.race([p, new Promise((r) => setTimeout(r, 15_000))]);
      for (const s of servers) await capped(s.close());
      await capped(browser?.close());
      if (root) rmSync(root, { recursive: true, force: true });
    }, 120_000);

    it('o projeto: 8 slides em 2 cenas (5 + 3), o tremor no grupo do palco', (t) => {
      if (!browser || !site) return t.skip();
      expect(site.slides).toHaveLength(8);
      expect(site.group).toMatch(/\//);
    });

    it('respiro com o personagem: nenhum quadro com faixa vazia (o pico incluído); fundo e personagem andam juntos', async (t) => {
      if (!browser || !site) return t.skip();
      const [s1, s2] = site.slides as [string, string];
      const { frames, rest, errors } = await shakeFrames(site, s1, s2);
      expect(errors).toEqual([]);
      const peak = frames.reduce((m, f) => (Math.abs(f.dx) > Math.abs(m.dx) ? f : m));
      // "forte" = 2,4 % da largura (23 px num palco de 960): o pico foi visto (≥ 90 %)
      expect(Math.abs(peak.dx)).toBeGreaterThanOrEqual(0.9 * 0.024 * 960);
      expect(frames.length).toBeGreaterThanOrEqual(20);
      for (const f of frames) {
        expect(f.empty, `t=${f.t} dx=${f.dx.toFixed(1)}`).toEqual(NONE);
        // o fundo e o personagem andam exatamente com o grupo
        for (const n of ['Fundo fundo_a', 'ANA']) {
          expect(Math.abs((f.moved[n]?.dx ?? NaN) - f.dx), n).toBeLessThan(0.5);
          expect(Math.abs((f.moved[n]?.dy ?? NaN) - f.dy), n).toBeLessThan(0.5);
        }
      }
      // pelos PIXELS: no pico, um pedaço só de fundo e um pedaço com a borda do personagem andaram o que o grupo andou
      for (const [x0, y0, x1, y1] of [
        [500, 40, 700, 120], // só fundo (o personagem está à esquerda)
        [100, 150, 300, 260], // fundo + a borda esquerda do personagem
      ] as const) {
        const got = await patchShift(rest, peak.png, x0, y0, x1, y1);
        expect(Math.abs(got.dx - peak.dx), `dx ${JSON.stringify(got)} × ${peak.dx.toFixed(1)}`).toBeLessThanOrEqual(1);
        expect(Math.abs(got.dy - peak.dy), `dy ${JSON.stringify(got)} × ${peak.dy.toFixed(1)}`).toBeLessThanOrEqual(1);
      }
      // o detector da TELA separa o fundo da tela: no repouso só com fundo (+ personagem), a borda não é tela
      const fundoSo = await borders(rest, TELA_BLUE_MIN);
      const total = 4 * 540 + 4 * 960;
      expect(fundoSo.left + fundoSo.right + fundoSo.top + fundoSo.bottom).toBeGreaterThanOrEqual(0.9 * total);
      console.log(
        `[roteiro-tremor] respiro: ${frames.length} quadros, pico dx ${peak.dx.toFixed(1)} px dy ${peak.dy.toFixed(1)} px, 0 px de borda vazia`,
      );
    });

    it('com caixa de fala: o palco treme e a caixa NÃO; nenhuma faixa vazia', async (t) => {
      if (!browser || !site) return t.skip();
      const [, s2, s3] = site.slides as [string, string, string];
      const { frames, errors } = await shakeFrames(site, s2, s3);
      expect(errors).toEqual([]);
      const peak = frames.reduce((m, f) => (Math.abs(f.dx) > Math.abs(m.dx) ? f : m));
      expect(Math.abs(peak.dx)).toBeGreaterThanOrEqual(0.9 * 0.024 * 960);
      for (const f of frames) {
        expect(f.empty, `t=${f.t}`).toEqual(NONE);
        for (const n of ['Caixa', 'Texto', 'Nome'])
          expect(Math.hypot(f.moved[n]?.dx ?? NaN, f.moved[n]?.dy ?? NaN), n).toBeLessThan(0.01);
      }
    });

    it('com a tela cheia aberta (fundo atrás): a tela treme junto e as bordas mostram SÓ a tela', async (t) => {
      if (!browser || !site) return t.skip();
      const [, , s3, s4] = site.slides as [string, string, string, string];
      const { frames, rest, errors } = await shakeFrames(site, s3, s4);
      expect(errors).toEqual([]);
      const peak = frames.reduce((m, f) => (Math.abs(f.dx) > Math.abs(m.dx) ? f : m));
      expect(Math.abs(peak.dx)).toBeGreaterThanOrEqual(0.9 * 0.024 * 960);
      for (const f of frames) {
        expect(f.empty, `t=${f.t}`).toEqual(NONE);
        // antes da correção: o fundo aparecia ao lado da ilustração (a tela tinha 960×540 exatos no grupo)
        expect(f.notTela, `t=${f.t} dx=${f.dx.toFixed(1)}`).toEqual(NONE);
        expect(Math.abs((f.moved['Tela tela_a']?.dx ?? NaN) - f.dx)).toBeLessThan(0.5);
      }
      const got = await patchShift(rest, peak.png, 300, 60, 700, 200);
      expect(Math.abs(got.dx - peak.dx), `${JSON.stringify(got)} × ${peak.dx.toFixed(1)}`).toBeLessThanOrEqual(1);
      expect(Math.abs(got.dy - peak.dy)).toBeLessThanOrEqual(1);
    });

    it('a tela cheia SEM @fundo: nenhuma faixa preta no pico, as bordas mostram SÓ a tela', async (t) => {
      if (!browser || !site) return t.skip();
      // a 2ª cena: "Uma ilustracao." (6º slide) → o passo do tremor (7º)
      const [s6, s7] = site.slides.slice(5, 7) as [string, string];
      const { frames, rest, errors } = await shakeFrames(site, s6, s7);
      expect(errors).toEqual([]);
      const peak = frames.reduce((m, f) => (Math.abs(f.dx) > Math.abs(m.dx) ? f : m));
      expect(Math.abs(peak.dx)).toBeGreaterThanOrEqual(0.9 * 0.024 * 960);
      expect(frames.length).toBeGreaterThanOrEqual(20);
      for (const f of frames) {
        // antes da correção: faixa preta de ~22 px no pico (a coluna de 2 px inteira, 540/540 linhas)
        expect(f.empty, `t=${f.t} dx=${f.dx.toFixed(1)}`).toEqual(NONE);
        expect(f.notTela, `t=${f.t} dx=${f.dx.toFixed(1)}`).toEqual(NONE);
        expect(Math.abs((f.moved['Tela tela_a']?.dx ?? NaN) - f.dx)).toBeLessThan(0.5);
      }
      const got = await patchShift(rest, peak.png, 300, 60, 700, 200);
      expect(Math.abs(got.dx - peak.dx), `${JSON.stringify(got)} × ${peak.dx.toFixed(1)}`).toBeLessThanOrEqual(1);
      expect(Math.abs(got.dy - peak.dy)).toBeLessThanOrEqual(1);
      console.log(
        `[roteiro-tremor] tela sem fundo: ${frames.length} quadros, pico dx ${peak.dx.toFixed(1)} px, 0 px de borda fora da tela`,
      );
    });

    it('controle negativo: com a amplitude acima da sangria, o pico MOSTRA a faixa vazia (o detector funciona)', async (t) => {
      if (!browser || !wide) return t.skip();
      const [s1, s2] = wide.slides as [string, string];
      const { frames } = await shakeFrames(wide, s1, s2);
      const peak = frames.reduce((m, f) => (Math.abs(f.dx) > Math.abs(m.dx) ? f : m));
      expect(Math.abs(peak.dx)).toBeGreaterThan(0.03 * 960);
      const side = peak.dx > 0 ? peak.empty.left : peak.empty.right;
      expect(side).toBeGreaterThan(500); // a coluna inteira da borda (2 × 540 px) sem arte
      console.log(
        `[roteiro-tremor] controle negativo (2,5×): pico dx ${peak.dx.toFixed(1)} px, ${side} px de borda vazia`,
      );
    });
  },
);
