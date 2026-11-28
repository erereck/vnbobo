// @vitest-environment node
/**
 * Depois da F8 — PE46 (trilha REVEAL; `docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7 (PE43–PE46)"): ENTRADA
 * FRIA (sem pré-carga) em rede lenta no Microsoft Edge. Repro SINTÉTICO: o slide "cartão" (fundo sólido) → um slide
 * com fundo de imagem de ruído 1920×1080 (~1,4 MB em WebP) e um objeto de imagem 1280×720 (~0,6 MB), com esmaecer; as
 * duas imagens não são pré-carregadas (a rota as recusa até a rede lenta ligar) e a rede é a "Slow 4G" do DevTools
 * (CDP `Network.emulateNetworkConditions`: 562,5 ms, 180.000 B/s). Amostrado a CADA quadro (`requestAnimationFrame`):
 * - nenhum quadro mostra uma imagem do slide novo antes do `decode()` dela (o pedido: nunca a imagem pela metade);
 * - a raiz nova fica invisível até a revelação (o teto venceu → a visão entra, as imagens não decodificadas seguram);
 * - cada imagem aparece inteira em ≤ `fadeMs` + 1 quadro depois do `decode()`;
 * - cenário do cartão: o quadro anterior (cartão) nunca "volta" — o peso dele na tela (1 − alfa visível da raiz nova)
 *   só cai.
 * E a rede normal: `timing.totalMs` de 20 entradas aquecidas (p50/p95), gravado para comparar antes × depois.
 * `PE46_OUT=<arquivo.json>` grava as medidas (fora do repositório). Pulado se o Edge não estiver instalado.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO_ROOT, buildPlayerOnce, launchEdge, waitReady, waitSlide, watchPage } from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const FIXTURE_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
/** Portas da trilha REVEAL (S0): 6740–6749. */
const PORT = 6744;
const BIG = 'a1b2c3d4e5f60718';
const MID = 'f0e1d2c3b4a59687';
/** Esmaecer da revelação (`RUNTIME_CONFIG.revealFadeMs`). */
const FADE_MS = 200;
/** Transição do slide frio (esmaecer). */
const TRANSITION_MS = 400;
/** "Slow 4G" do DevTools. */
const SLOW_4G = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };

let browser: Browser | null = null;
let served: Served | null = null;
let workDir: string | null = null;
const out: Record<string, unknown> = {};

/** Imagem de ruído (não comprime) em WebP. */
async function noiseWebp(w: number, h: number, seed: number): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const raw = Buffer.alloc(w * h * 3);
  let s = seed;
  for (let i = 0; i < raw.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    raw[i] = s >> 16;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .webp({ quality: 80 })
    .toBuffer();
}

async function makeProject(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-pe46-'));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  for (const [id, w, h, seed] of [
    [BIG, 1920, 1080, 12345],
    [MID, 1280, 720, 777],
  ] as const) {
    const buf = await noiseWebp(w, h, seed);
    writeFileSync(join(dir, 'assets', `${id}.webp`), buf);
    p.assets[id] = {
      kind: 'image',
      mime: 'image/webp',
      file: `assets/${id}.webp`,
      bytes: buf.length,
      w,
      h,
      hasAlpha: false,
      originalName: `ruido-${w}.webp`,
      origin: [],
    };
  }
  const secPath = join(dir, 'chapters', 'demo', 'main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8'));
  const cold = sec.slides.find((x: { id: string }) => x.id === 'demo.s257');
  cold.background = { type: 'image', image: { asset: BIG }, mode: 'stretch' };
  cold.transition = { type: 'fade', ms: TRANSITION_MS };
  cold.objects.unshift({
    id: 'demo.s257/90',
    name: 'Quadro',
    kind: 'image',
    x: 480,
    y: 60,
    w: 400,
    h: 225,
    image: { asset: MID },
  });
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(secPath, JSON.stringify(sec));
  return dir;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  workDir = await makeProject();
  served = await serveProject({ projectDir: workDir, playerDir, port: PORT });
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await served?.close();
  if (workDir) rmSync(workDir, { recursive: true, force: true });
  if (process.env['PE46_OUT']) writeFileSync(process.env['PE46_OUT'], JSON.stringify(out, null, 1));
}, 180_000);

interface Frame {
  t: number;
  /** Raiz antiga (cartão) na tela: opacidade computada (null = não existe mais). */
  old: number | null;
  /** Raiz nova: existe, `visibility` e opacidade computadas. */
  newVis: string | null;
  newOp: number;
  imgs: { key: string; op: number }[];
}

/** Registra o `decode()` de cada URL (1ª resolução, de qualquer elemento) e o quadro a quadro. */
const INIT = (): void => {
  const w = window as unknown as { __dec: Record<string, number> };
  w.__dec = {};
  const keyOf = (u: string): string => u.split('/').pop() ?? u;
  const protos = [
    HTMLImageElement.prototype,
    (window as unknown as { SVGImageElement?: { prototype: object } }).SVGImageElement?.prototype,
  ];
  for (const P of protos as ({ decode?: () => Promise<void> } | undefined)[]) {
    if (!P || typeof P.decode !== 'function') continue;
    const orig = P.decode;
    P.decode = function (this: Element & { src?: string }) {
      const url = this.getAttribute('src') ?? this.getAttribute('href') ?? this.src ?? '';
      return orig.call(this).then((v: void) => {
        const k = keyOf(url);
        if (k && !(k in w.__dec)) w.__dec[k] = performance.now();
        return v;
      });
    };
  }
};

async function startSampler(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __stop: boolean };
    w.__frames = [];
    w.__stop = false;
    // lido DEPOIS da pintura do quadro (o `setTimeout` depois do rAF): o que o quadro `t` mostrou, com todos os rAF do
    // jogo já aplicados
    const sample = (t: number): void => {
      const oldRoot = document.querySelector<HTMLElement>('.nv-slide[data-nv-slide="demo.s256"]');
      const newRoot = document.querySelector<HTMLElement>('.nv-slide[data-nv-slide="demo.s257"]');
      const f: Frame = { t, old: null, newVis: null, newOp: 0, imgs: [] };
      if (oldRoot) f.old = parseFloat(getComputedStyle(oldRoot).opacity);
      if (newRoot) {
        const cs = getComputedStyle(newRoot);
        f.newVis = cs.visibility;
        f.newOp = parseFloat(cs.opacity);
        for (const el of newRoot.querySelectorAll('img, image')) {
          const url = el.getAttribute('src') ?? el.getAttribute('href') ?? '';
          f.imgs.push({ key: url.split('/').pop() ?? url, op: parseFloat(getComputedStyle(el).opacity) });
        }
      }
      w.__frames.push(f);
    };
    const tick = (t: number): void => {
      if (w.__stop) return;
      setTimeout(() => sample(t), 0);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] as number;
};

describe('PE46 — entrada fria em rede lenta (Edge)', () => {
  it('nenhum quadro com imagem antes do decode(); raiz nova invisível até revelar; o cartão nunca volta', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await browser.newContext({
      viewport: { width: 800, height: 360 },
      locale: 'pt-BR',
      serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.addInitScript(INIT);
    let armed = false;
    for (const id of [BIG, MID])
      await page.route(`**/media/${id}*`, (route) => (armed ? route.continue() : route.abort()));
    await page.goto(`${served.url}?slide=demo.s256&seed=pe46`);
    await waitReady(page);
    await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
    await waitSlide(page, 'demo.s256', 30_000);
    await page.waitForTimeout(1500); // a pré-carga tenta (e não consegue) as imagens do próximo slide
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
    armed = true;
    const conn = await page.evaluate(() => {
      const c = (navigator as unknown as { connection?: { effectiveType?: string } }).connection;
      return c?.effectiveType ?? null;
    });
    await startSampler(page);
    const t0 = await page.evaluate(() => performance.now());
    void page.evaluate(() => window.__vnbobo?.goto('demo.s257')).catch(() => undefined);
    await waitSlide(page, 'demo.s257', 60_000);
    // as duas imagens decodificadas + o esmaecer + folga
    await page.waitForFunction(
      (keys) =>
        keys.every((k) =>
          Object.keys((window as unknown as { __dec: Record<string, number> }).__dec).some((d) => d.startsWith(k)),
        ),
      [BIG, MID],
      { timeout: 60_000, polling: 100 },
    );
    await page.waitForTimeout(FADE_MS + 500);
    const data = await page.evaluate(() => {
      const w = window as unknown as { __frames: Frame[]; __stop: boolean; __dec: Record<string, number> };
      w.__stop = true;
      const res = performance
        .getEntriesByType('resource')
        .filter((e) => /\.webp/.test(e.name))
        .map((e) => ({
          key: e.name.split('/').pop() as string,
          start: e.startTime,
          end: (e as PerformanceResourceTiming).responseEnd,
        }));
      return { frames: w.__frames, dec: w.__dec, res, errors: window.__vnbobo?.errors() ?? [] };
    });
    await ctx.close();

    const decT = (key: string): number => data.dec[key] ?? Infinity;
    const frames = data.frames;
    // 1) imagem visível antes do decode()
    let early = 0;
    const firstFull = new Map<string, number>();
    for (const f of frames) {
      const rootAlpha = f.newVis === 'visible' ? f.newOp : 0;
      for (const im of f.imgs) {
        const alpha = rootAlpha * im.op;
        if (alpha > 0.01 && f.t < decT(im.key)) early++;
        if (rootAlpha >= 0.999 && im.op >= 0.999 && f.t >= decT(im.key) && !firstFull.has(im.key))
          firstFull.set(im.key, f.t);
      }
    }
    // 2) raiz nova invisível até a revelação (o 1º quadro com ela visível é o da revelação: depois dele, sempre visível)
    const seen = frames.filter((f) => f.newVis !== null);
    const firstVisible = seen.findIndex((f) => f.newVis === 'visible' && f.newOp > 0);
    const hiddenAfterReveal =
      firstVisible < 0 ? 0 : seen.slice(firstVisible).filter((f) => f.newVis !== 'visible').length;
    const tMount = seen[0]?.t ?? NaN;
    const tReveal = firstVisible >= 0 ? (seen[firstVisible] as Frame).t : NaN;
    // 3) cada imagem inteira em ≤ fadeMs + 1 quadro depois do decode() — só as que decodificaram DEPOIS da revelação
    //    (antes dela a transição do slide é que revela)
    const frameMs = pct(
      frames.slice(1).map((f, i) => f.t - (frames[i] as Frame).t),
      50,
    );
    const lag: Record<string, number> = {};
    for (const k of [BIG, MID]) {
      const key = Object.keys(data.dec).find((d) => d.startsWith(k)) as string;
      const full = firstFull.get(key);
      if (full !== undefined && decT(key) > tReveal + TRANSITION_MS) lag[k] = full - decT(key);
    }
    // 4) o cartão nunca volta: peso dele = 1 − alfa visível da raiz nova, enquanto ele existe; só pode cair
    let back = 0;
    let prev = 1;
    for (const f of frames) {
      if (f.old === null) break;
      const weight = f.old * (1 - (f.newVis === 'visible' ? f.newOp : 0));
      if (weight > prev + 0.01) back++;
      prev = weight;
    }
    const m = {
      effectiveType: conn,
      frames: frames.length,
      frameMs,
      earlyFrames: early,
      mountToRevealMs: tReveal - tMount,
      revealAfterGotoMs: tReveal - t0,
      hiddenAfterReveal,
      decodeAfterGotoMs: Object.fromEntries(
        Object.entries(data.dec).map(([k, v]) => [k.slice(0, 8), Math.round(v - t0)]),
      ),
      resources: data.res
        .filter((r) => r.key.startsWith(BIG) || r.key.startsWith(MID))
        .map((r) => ({ key: r.key.slice(0, 8), start: Math.round(r.start - t0), end: Math.round(r.end - t0) })),
      fullAfterDecodeMs: lag,
      cardComesBack: back,
      readyWarn: data.errors.filter((e) => /não ficaram prontas/.test(e)),
      pageErrors: log.pageErrors,
    };
    out['cold'] = m;
    console.log('PE46 frio', JSON.stringify(m));
    expect(log.pageErrors).toEqual([]);
    expect(early).toBe(0);
    expect(hiddenAfterReveal).toBe(0);
    expect(back).toBe(0);
    // PE55 (f8n): com o fundo solto pré-carregado, ele pode decodificar ANTES da revelação (dentro de t0 + 2·limit);
    // aí não há esmaecer depois dela. Cada imagem decodificada DEPOIS da revelação precisa aparecer inteira (lag)
    const lateKeys = [BIG, MID].filter((k) => {
      const key = Object.keys(data.dec).find((d) => d.startsWith(k));
      return key !== undefined && decT(key) > tReveal + TRANSITION_MS;
    });
    for (const k of lateKeys) expect(lag[k]).toBeDefined();
    for (const v of Object.values(lag)) expect(v).toBeLessThanOrEqual(FADE_MS + frameMs + 2);
  }, 180_000);

  it('rede normal: timing.totalMs de 20 entradas aquecidas (p50/p95 gravados)', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await browser.newContext({
      viewport: { width: 800, height: 360 },
      locale: 'pt-BR',
      serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${served.url}?slide=demo.s256&seed=pe46w`);
    await waitReady(page);
    await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
    await waitSlide(page, 'demo.s256', 30_000);
    for (let i = 0; i < 22; i++) {
      await page.evaluate(() => window.__vnbobo?.goto('demo.s257'));
      await waitSlide(page, 'demo.s257');
      await page.evaluate(() => window.__vnbobo?.goto('demo.s256'));
      await waitSlide(page, 'demo.s256');
    }
    const timings = await page.evaluate(() => window.__vnbobo?.timings?.() ?? []);
    await ctx.close();
    const warm = timings
      .filter((x) => x.slide === 'demo.s257')
      .slice(2)
      .map((x) => x.timing.totalMs);
    const m = { n: warm.length, p50: pct(warm, 50), p95: pct(warm, 95), max: Math.max(...warm) };
    out['warm'] = m;
    console.log('PE46 aquecido', JSON.stringify(m));
    expect(log.pageErrors).toEqual([]);
    expect(warm.length).toBe(20);
  }, 180_000);
});
