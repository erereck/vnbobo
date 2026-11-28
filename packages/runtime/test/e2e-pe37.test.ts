// @vitest-environment node
/**
 * PE37 (depois da F8) no Microsoft Edge INSTALADO (`playwright-core`, `channel: 'msedge'`; sem Edge = pulado): o ALVO
 * DE TOQUE de um botão `ui` com clique (o "Continuar"/"Voltar" de uma tela desenhada) medido com TOQUES de verdade a
 * cada 1 px numa linha vertical pelo centro dele, no `@vnbobo/runtime` + `@vnbobo/render` num build de PRODUÇÃO (a
 * página `test/e2e-logic/`, reaproveitada sem mudança). Palco 960×540, botão de 67,5 pt de altura:
 * - 360×640 (celular em pé, escala 0,375 → o botão desenhado tem ~25 px): o alvo ≥ 44 px;
 * - 800×360 e 1280×720 (escala ≥ 0,667 → o botão já tem ≥ 45 px): o alvo = o de antes (o desenho);
 * - o vão livre: o alvo ampliado não cobre o botão vizinho (cada um continua com o seu);
 * - slide com ID do PowerPoint (sldId em dígitos): nada muda (o alvo ampliado só vale em slide criado no VNbobo);
 * - arte SEM ação pintada por cima do botão logo acima dele (um título, a 2 pt) e nada embaixo: o alvo cresce para
 *   o lado LIVRE (embaixo) e chega a 44 px a 360×640 e a 800×360 (correção da verificação: antes ficava em 31/37 px).
 * Servidor na faixa de portas da trilha RUNTIME (6720–6729); o Edge com perfil temporário próprio do Playwright.
 * Projeto SINTÉTICO.
 */
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import type { Project, Slide } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchEdge } from '../../player/test/support/edge.ts';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import type { BootConfig } from './e2e-logic/main.ts';

const HARNESS = resolve(import.meta.dirname, 'e2e-logic');
/** Slide criado no VNbobo (ULID) e slide vindo do PowerPoint (sldId em dígitos). */
const ULID_SLIDE = `demo.s01J${'0'.repeat(23)}`;
const PORTS = [6720, 6721, 6722, 6723, 6724, 6725, 6726, 6727, 6728, 6729];
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

let browser: Browser | null = null;
let server: Server | null = null;
let base = '';
let out = '';

function listen(s: Server, port: number): Promise<boolean> {
  return new Promise((r) => {
    const fail = (): void => r(false);
    s.once('error', fail);
    s.listen(port, '127.0.0.1', () => {
      s.off('error', fail);
      r(true);
    });
  });
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  out = mkdtempSync(join(tmpdir(), 'vnbobo-pe37-'));
  const { build } = await import('vite');
  const prev = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = 'production';
  try {
    await build({
      root: HARNESS,
      configFile: false,
      base: './',
      mode: 'production',
      logLevel: 'warn',
      build: { outDir: out, emptyOutDir: true, target: 'es2022', sourcemap: false },
    });
  } finally {
    if (prev === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = prev;
  }
  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^[\\/]+/, '');
    const file = join(out, path || 'index.html');
    if (!file.startsWith(out) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  };
  for (const port of PORTS) {
    const s = createServer(handler);
    if (await listen(s, port)) {
      server = s;
      base = `http://127.0.0.1:${port}/`;
      break;
    }
  }
  if (!server) throw new Error('PE37: nenhuma porta livre em 6720–6729');
}, 180_000);

afterAll(async () => {
  // o Edge desta máquina demora a FECHAR (ver `e2e-logic.test.ts`): espera no máximo 15 s
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 15_000))]);
  server?.closeAllConnections();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  if (out) rmSync(out, { recursive: true, force: true });
}, 60_000);

const shape = (id: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) =>
  ({
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#336699' },
    ...extra,
  }) as Slide['objects'][number];

const add = (name: string) => ({ click: [{ do: 'setVar', name, op: 'add', value: '1' }] });

/**
 * Uma tela desenhada: cenário em tela cheia SEM ação (o fundo), o botão "A" (ui, 67,5 pt de altura) e, 30 pt abaixo,
 * o botão "B" (ui, idem) — o vão livre entre eles é de 30 pt. Texto de fala embaixo, longe.
 */
function screenSlide(id: string, deco: boolean): Slide {
  if (deco)
    return {
      id,
      hidden: false,
      background: { type: 'solid', color: '#202830' },
      advance: { onClick: false },
      objects: [
        shape(`${id}/1`, 0, 0, 960, 540, { fill: { type: 'solid', color: '#405060' } }),
        shape(`${id}/2`, 380, 150, 200, 40, { ui: true, on: add('A') }),
        // o título da tela: pintado DEPOIS do botão, 2 pt acima dele, sem ação
        shape(`${id}/4`, 360, 100, 240, 48, { fill: { type: 'solid', color: '#a0a0a0' } }),
      ],
    } as Slide;
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#202830' },
    advance: { onClick: false },
    objects: [
      shape(`${id}/1`, 0, 0, 960, 540, { fill: { type: 'solid', color: '#405060' } }),
      shape(`${id}/2`, 380, 150, 200, 67.5, { ui: true, on: add('A') }),
      shape(`${id}/3`, 380, 247.5, 200, 67.5, { ui: true, on: add('B') }),
    ],
  } as Slide;
}

function config(slideId: string, deco = false): BootConfig {
  const s = screenSlide(slideId, deco);
  const p = JSON.parse(JSON.stringify(project)) as Project;
  p.id = 'pe37';
  p.start = s.id;
  p.variables = [
    { name: 'A', type: 'number', initial: 0, scope: 'series' },
    { name: 'B', type: 'number', initial: 0, scope: 'series' },
  ];
  p.chapters = [
    {
      id: 'demo',
      title: 'Demo',
      start: s.id,
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'Principal', file: 'chapters/demo/main.json', slides: [s.id], hidden: [] }],
    },
  ];
  delete (p as { import?: unknown }).import;
  return { project: p, slides: [s], skipTransitions: true };
}

interface Scan {
  /** Faixa vertical (px de tela) cujo toque contou para A e para B. */
  a: number;
  b: number;
  /** Toques que contaram para os dois ao mesmo tempo (deve ser 0). */
  both: number;
  /** Altura do botão A desenhado (px de tela) — a arte não muda. */
  artA: number;
}

async function scan(width: number, height: number, slideId: string, deco = false): Promise<Scan> {
  const ctx = await (browser as Browser).newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  });
  try {
    const page: Page = await ctx.newPage();
    await page.goto(base);
    await page.waitForFunction(() => window.__l02 !== undefined, undefined, { timeout: 30_000 });
    await page.evaluate(
      (json) => window.__l02.boot(JSON.parse(json) as BootConfig),
      JSON.stringify(config(slideId, deco)),
    );
    await page.waitForFunction((s) => window.__l02.game().slide?.id === s, slideId, { timeout: 15_000 });
    const box = await page.evaluate((id) => {
      const el = window.__l02.host()?.querySelector<HTMLElement>(`[data-nv-id="${id}"]`);
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, top: r.top, h: r.height } : null;
    }, `${slideId}/2`);
    if (!box) throw new Error('botão A não montado');
    const vars = () => page.evaluate(() => ({ ...window.__l02.game().state.vars }) as Record<string, number>);
    let a = 0;
    let b = 0;
    let both = 0;
    // de 40 px acima do botão A até 40 px abaixo do B (o pé do B fica a 165 pt do topo do A), a cada 1 px
    // (com o título: de 40 px acima do botão até 80 px abaixo do pé dele)
    const last = deco ? box.top + box.h + 80 : box.top + (box.h * 165) / 67.5 + 40;
    for (let y = Math.floor(box.top - 40); y <= Math.ceil(last); y++) {
      const before = await vars();
      await page.touchscreen.tap(box.x, y + 0.5);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const now = await vars();
      const da = (now['A'] ?? 0) - (before['A'] ?? 0);
      const db = (now['B'] ?? 0) - (before['B'] ?? 0);
      if (da > 0) a++;
      if (db > 0) b++;
      if (da > 0 && db > 0) both++;
    }
    return { a, b, both, artA: box.h };
  } finally {
    await ctx.close();
  }
}

describe('PE37 — alvo de toque ≥ 44 px em botão ui de tela desenhada (Edge)', () => {
  it('360×640: alvo ≥ 44 px sem mexer na arte e sem invadir o vizinho; 800×360 e 1280×720 como o desenho; sldId intacto', async () => {
    if (!browser) return;
    const small = await scan(360, 640, ULID_SLIDE);
    const mid = await scan(800, 360, ULID_SLIDE);
    const big = await scan(1280, 720, ULID_SLIDE);
    const ppt = await scan(360, 640, 'demo.s256');
    const measured = JSON.stringify({ small, mid, big, ppt });
    if (process.env['VNBOBO_PE37_OUT']) writeFileSync(process.env['VNBOBO_PE37_OUT'], measured);
    expect(small.artA).toBeLessThan(30); // a arte continua ~25 px
    expect(small.a).toBeGreaterThanOrEqual(44);
    expect(small.b).toBeGreaterThanOrEqual(44);
    expect(small.both).toBe(0);
    // escala grande: a arte já tem ≥ 44 px — alvo = o desenho (±1 px de arredondamento do toque)
    expect(Math.abs(mid.a - mid.artA)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(big.a - big.artA)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(mid.b - mid.artA)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(big.b - big.artA)).toBeLessThanOrEqual(1.5);
    expect(mid.both + big.both).toBe(0);
    // slide do PowerPoint: como antes (a ampliação CENTRADA do render: 40 px, metade do vão para cada um — medido antes
    // do PE37 também no slide do VNbobo)
    expect(ppt.a).toBeLessThan(44);
    expect(Math.abs(ppt.a - 40)).toBeLessThanOrEqual(1);
    expect(ppt.both).toBe(0);
  }, 300_000);

  it('título sem ação pintado logo acima do botão, nada embaixo: o alvo cresce para baixo e chega a 44 px', async () => {
    if (!browser) return;
    const small = await scan(360, 640, ULID_SLIDE, true);
    const mid = await scan(800, 360, ULID_SLIDE, true);
    const big = await scan(1280, 720, ULID_SLIDE, true);
    if (process.env['VNBOBO_PE37_OUT'])
      writeFileSync(`${process.env['VNBOBO_PE37_OUT']}.deco.json`, JSON.stringify({ small, mid, big }));
    expect(small.artA).toBeLessThan(20); // a arte continua ~15 px
    expect(small.a).toBeGreaterThanOrEqual(44);
    expect(mid.a).toBeGreaterThanOrEqual(44);
    expect(Math.abs(big.a - big.artA)).toBeLessThanOrEqual(1.5); // ~53 px: como o desenho
    expect(small.b + mid.b + big.b).toBe(0);
  }, 300_000);
});
