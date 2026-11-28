// @vitest-environment node
/**
 * F8.06 no Microsoft Edge — saves completos (F8_DESENHO §5.3) num SITE DE VERDADE: `buildSite` da CLI (o mesmo do
 * Publicar do editor) sobre uma cópia SINTÉTICA da fixture `minimal` com 24 slots e um fundo de imagem de ruído, o
 * player de produção (`vite build`), IndexedDB real e um perfil PERSISTENTE do navegador (fechar e reabrir).
 *
 * 1. Teclado só: sobrescrever pede confirmação (foco inicial em "Voltar", Tab preso, Esc cancela e o foco volta);
 *    apagar idem; 24 slots em 2 páginas; um save num slot 1..9 carrega; fechar e reabrir o navegador mantém tudo.
 *    Mede o p95 de `Game.save` (30 gravações).
 * 2. (com a ligação `attachSaves` no `app.ts` — pedido ao arquiteto de plantão; pulado sem ela) F5/F9, a miniatura
 *    no slot (a variante pequena do build, ≤ 30 KB) e o histórico depois de carregar.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BuildManifest, Project, SectionFile } from '@vnbobo/format';
import { REPO_ROOT, buildPlayerOnce, waitReady, waitScreen, waitSlide, watchPage } from './support/edge.ts';

const WIRED = readFileSync(resolve(REPO_ROOT, 'packages/player/src/app.ts'), 'utf8').includes('attachSaves(');
const temps: string[] = [];
const temp = (p: string): string => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};

let site: { url: string; out: string; server: Server; manifest: BuildManifest; bg: string } | null = null;
let edgeOk = true;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

async function noisyPng(w: number, h: number, seed: number): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  let x = seed;
  for (let i = 0; i < w * h; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const n = (x >>> 0) & 63;
    raw[i * 3] = Math.min(255, Math.floor(((i % w) / w) * 190) + n);
    raw[i * 3 + 1] = Math.min(255, Math.floor((Math.floor(i / w) / h) * 190) + n);
    raw[i * 3 + 2] = 120 + n;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

beforeAll(async () => {
  try {
    const { chromium } = await import('playwright-core');
    const b = await chromium.launch({ channel: 'msedge', headless: true });
    await b.close();
  } catch {
    edgeOk = false;
    return;
  }
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const root = temp('vnbobo-e2e-f806-');
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, 'saves-f806');
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  project.id = 'saves-f806';
  project.player.saveSlots = 24;
  const bytes = await noisyPng(1920, 1080, 31);
  const bg = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  writeFileSync(join(dir, 'assets', `${bg}.png`), bytes);
  project.assets[bg] = {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${bg}.png`,
    bytes: bytes.length,
    w: 1920,
    h: 1080,
    hasAlpha: false,
    originalName: 'fundo.png',
    origin: [],
  } as never;
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
  const secPath = join(dir, 'chapters', 'demo', 'main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8')) as SectionFile;
  const first = sec.slides.find((s) => s.id === 'demo.s256');
  if (first) first.background = { type: 'image', image: { asset: bg }, mode: 'stretch' };
  writeFileSync(secPath, JSON.stringify(sec));
  const r = await buildSite('saves-f806', {
    paths,
    playerDist: playerDir,
    engine: { version: '0.0.0' },
    now: () => new Date('2026-10-26T12:00:00.000Z'),
  });
  const out = r.outDir;
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    let rel = decodeURIComponent(u.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const abs = normalize(join(out, rel));
    if (!abs.startsWith(out + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', MIME[extname(abs)] ?? 'application/octet-stream');
    res.end(readFileSync(abs));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as { port: number }).port;
  const manifest = JSON.parse(readFileSync(join(out, 'game', 'build.json'), 'utf8')) as BuildManifest;
  site = { url: `http://127.0.0.1:${port}/`, out, server, manifest, bg };
}, 300_000);

afterAll(async () => {
  await new Promise<void>((ok) => (site ? site.server.close(() => ok()) : ok()));
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}, 120_000);

async function open(profile: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const { chromium } = await import('playwright-core');
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'msedge',
    headless: true,
    viewport: { width: 800, height: 360 },
    serviceWorkers: 'block',
    locale: 'pt-BR',
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  return { ctx, page };
}

const focused = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.activeElement?.getAttribute('data-nv-action') ?? null);
const click = (page: Page, id: string): Promise<void> => page.click(`[data-nv-action="${id}"]`);
const has = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((a) => document.querySelector(`[data-nv-action="${a}"]`) !== null, id);

async function startGame(page: Page): Promise<void> {
  await page.goto(`${site?.url}?seed=f806`);
  await waitReady(page);
  await click(page, 'tap-to-play');
  await waitScreen(page, 'title');
  await click(page, 'new-game');
  await waitSlide(page, 'demo.s256');
}

describe('F8.06 no Edge — saves completos', () => {
  it('confirmação por teclado, páginas, apagar, slot 1..9 e fechar/reabrir o navegador', async (t) => {
    if (!edgeOk || !site) return t.skip();
    expect(Object.keys(site.manifest.thumbs ?? {})).toContain(site.bg);
    const profile = temp('vnbobo-f806-perfil-');
    let { ctx, page } = await open(profile);
    const log = watchPage(page);
    await startGame(page);
    // p95 de Game.save (30 gravações no slot 1, IndexedDB de verdade)
    const times = await page.evaluate(async () => {
      const g = window.__vnbobo?.game?.() as unknown as { save(s: string): Promise<{ thumb?: string }> };
      const out: number[] = [];
      let thumb: string | undefined;
      for (let i = 0; i < 30; i++) {
        const t0 = performance.now();
        thumb = (await g.save('1')).thumb;
        out.push(performance.now() - t0);
      }
      return { out, thumb };
    });
    const sorted = [...times.out].sort((a, b) => a - b);
    const p50 = sorted[14] as number;
    const p95 = sorted[28] as number;
    expect(times.thumb).toBe(site.bg);
    await page.evaluate(() => window.__vnbobo?.game?.()?.save('9'));
    // Pausa › Salvar › Slot 1 (ocupado) pelo teclado
    await click(page, 'pause');
    await page.waitForSelector('[data-nv-action="save"]');
    await click(page, 'save');
    await page.waitForSelector('[data-nv-action="slot-1"]');
    expect(await page.textContent('.nvp-page')).toBe('Página 1 de 2');
    await page.focus('[data-nv-action="slot-1"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="alertdialog"]');
    expect(await focused(page)).toBe('confirm-cancel');
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('confirm-ok');
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('confirm-cancel');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="alertdialog"]', { state: 'detached' });
    expect(await focused(page)).toBe('slot-1');
    expect(await has(page, 'slot-1')).toBe(true);
    // Enter de novo → Tab → Enter = Substituir: a tela fecha (gravou)
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="alertdialog"]');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-nv-action="slot-1"]', { state: 'detached' });
    // página 2: slot 13 (vazio, sem confirmação)
    await click(page, 'save');
    await page.waitForSelector('[data-nv-action="page-next"]');
    await click(page, 'page-next');
    await page.waitForSelector('[data-nv-action="slot-13"]');
    expect(await page.textContent('.nvp-page')).toBe('Página 2 de 2');
    await click(page, 'slot-13');
    await page.waitForSelector('[data-nv-action="slot-13"]', { state: 'detached' });
    // Carregar › Apagar o 9: "Voltar" (foco inicial) desiste; Tab + Enter apaga
    await click(page, 'load');
    await page.waitForSelector('[data-nv-action="delete-9"]');
    await page.focus('[data-nv-action="delete-9"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="alertdialog"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="alertdialog"]', { state: 'detached' });
    expect(await focused(page)).toBe('delete-9');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="alertdialog"]');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-nv-action="delete-9"]', { state: 'detached' });
    expect(await page.textContent('[data-nv-action="slot-9"]')).toMatch(/vazio/);
    expect(log.pageErrors).toEqual([]);
    // fecha o NAVEGADOR e reabre com o mesmo perfil
    await ctx.close();
    ({ ctx, page } = await open(profile));
    await page.goto(`${site.url}?seed=f806`);
    await waitReady(page);
    await click(page, 'tap-to-play');
    await waitScreen(page, 'title');
    await click(page, 'load');
    await page.waitForSelector('[data-nv-action="slot-1"]');
    const disabled = (id: string): Promise<boolean> =>
      page.evaluate((a) => (document.querySelector(`[data-nv-action="${a}"]`) as HTMLButtonElement).disabled, id);
    expect(await disabled('slot-1')).toBe(false);
    expect(await disabled('slot-9')).toBe(true);
    await click(page, 'page-next');
    await page.waitForSelector('[data-nv-action="slot-13"]');
    expect(await disabled('slot-13')).toBe(false);
    await click(page, 'slot-13');
    await waitSlide(page, 'demo.s256');
    console.log(`[F8.06] Edge: Game.save p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms (30 gravações)`);
    await ctx.close();
  }, 180_000);

  it.skipIf(!WIRED)(
    '(ligado no app) F5/F9, miniatura no slot e histórico depois de carregar',
    async (t) => {
      if (!edgeOk || !site) return t.skip();
      const { ctx, page } = await open(temp('vnbobo-f806-perfil2-'));
      await startGame(page);
      await page.keyboard.press('F5');
      await page.waitForFunction(() => document.querySelector('.nvp-toast')?.textContent?.includes('rápida'));
      await page.evaluate(() => window.__vnbobo?.goto('demo.s259'));
      await waitSlide(page, 'demo.s259');
      await page.keyboard.press('F9');
      await waitSlide(page, 'demo.s256');
      await click(page, 'pause');
      await click(page, 'load');
      // plantão 2a: com 24 slots o rápido fica na ÚLTIMA página (depois dos manuais)
      await page.waitForSelector('.nvp-slot');
      for (let i = 0; i < 5 && !(await page.$('.nvp-slot-thumb')); i++) {
        if (!(await page.$('[data-nv-action="page-next"]:not([disabled])'))) break;
        await click(page, 'page-next');
        await page.waitForTimeout(200);
      }
      await page.waitForSelector('.nvp-slot-thumb');
      const thumb = await page.evaluate(async () => {
        const img = document.querySelector('.nvp-slot-thumb') as HTMLImageElement;
        await img.decode().catch(() => undefined);
        return { src: img.src, w: img.naturalWidth };
      });
      expect(thumb.w).toBe(320);
      const file = site.manifest.thumbs?.[site.bg]?.file as string;
      expect(thumb.src.endsWith(file)).toBe(true);
      expect(statSync(join(site.out, 'game', file)).size).toBeLessThanOrEqual(30 * 1024);
      await ctx.close();
    },
    120_000,
  );
});
