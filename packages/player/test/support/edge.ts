/**
 * Apoio dos testes do player no Microsoft Edge INSTALADO (`playwright-core`, `channel:
 * 'msedge'` — nunca baixar navegadores; DECISOES/DEPENDENCIAS). Build do player numa pasta
 * temporária (não mexe em `packages/player/dist`), contexto de celular Android em paisagem,
 * coleta de console/erros e métricas de vazamento pelo protocolo do Chromium.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core';

export const PLAYER_DIR = resolve(import.meta.dirname, '..', '..');
export const REPO_ROOT = resolve(PLAYER_DIR, '..', '..');

/** Android Chrome em paisagem (viewport 800×360, toque). */
export const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

let buildPromise: Promise<string> | null = null;

/** `vite build` do player numa pasta temporária (uma vez por processo). */
export function buildPlayerOnce(): Promise<string> {
  if (!buildPromise) {
    buildPromise = (async () => {
      const out = mkdtempSync(join(tmpdir(), 'vnbobo-player-'));
      const { build } = await import('vite');
      // O Vitest põe `NODE_ENV=test` e o Vite só liga `import.meta.env.PROD` com `NODE_ENV=production`:
      // sem isto o bundle dos testes NUNCA registrava o service worker (o `main.ts` exige PROD) — G7, PWA.
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        await build({
          root: PLAYER_DIR,
          configFile: join(PLAYER_DIR, 'vite.config.ts'),
          mode: 'production',
          logLevel: 'warn',
          build: { outDir: out, emptyOutDir: true, sourcemap: false },
        });
      } finally {
        if (prevEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevEnv;
      }
      process.once('exit', () => {
        try {
          rmSync(out, { recursive: true, force: true });
        } catch {
          // pasta temporária
        }
      });
      return out;
    })();
  }
  return buildPromise;
}

/**
 * Abre o Edge headless; `null` se não houver Edge (o teste é pulado). `realAutoplay`: SEM a flag
 * que libera tocar sem gesto — a política de verdade do Chrome Android (o áudio só toca depois do
 * "Toque para jogar"); os testes de áudio usam assim.
 */
export async function launchEdge(opts: { realAutoplay?: boolean } = {}): Promise<Browser | null> {
  try {
    const { chromium } = await import('playwright-core');
    return await chromium.launch({
      channel: 'msedge',
      headless: true,
      args: opts.realAutoplay ? [] : ['--autoplay-policy=no-user-gesture-required'],
    });
  } catch {
    return null;
  }
}

/** Instala (antes de carregar a página) o registro de TODO `<audio>`/`<video>` criado: `window.__nvMedia`. */
export async function trackMedia(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __nvMedia: HTMLMediaElement[] };
    w.__nvMedia = [];
    const orig = Document.prototype.createElement;
    Document.prototype.createElement = function (this: Document, tag: string, o?: ElementCreationOptions) {
      const el = orig.call(this, tag, o);
      if (el instanceof HTMLMediaElement) w.__nvMedia.push(el);
      return el;
    } as typeof Document.prototype.createElement;
  });
}

export interface MediaSample {
  /** Posição em `window.__nvMedia` (identidade estável; o `src` some quando a mídia é liberada). */
  i: number;
  src: string;
  paused: boolean;
  t: number;
  connected: boolean;
  inCarry: boolean;
}

/** Estado de todas as mídias criadas desde o carregamento (ver `trackMedia`). */
export async function mediaSamples(page: Page): Promise<MediaSample[]> {
  return page.evaluate(() =>
    (window as unknown as { __nvMedia: HTMLMediaElement[] }).__nvMedia.map((e, i) => ({
      i,
      src: e.getAttribute('src') ?? '',
      paused: e.paused,
      t: e.currentTime,
      connected: e.isConnected,
      inCarry: e.closest('[data-nv-carry]') !== null,
    })),
  );
}

export async function androidContext(
  browser: Browser,
  opts: { width?: number; height?: number } = {},
): Promise<BrowserContext> {
  return browser.newContext({
    viewport: { width: opts.width ?? 800, height: opts.height ?? 360 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  });
}

export interface PageLog {
  console: { type: string; text: string }[];
  pageErrors: string[];
  failedRequests: string[];
}

/** Coleta console (erros/avisos), exceções da página e requisições que falharam. */
export function watchPage(page: Page): PageLog {
  const log: PageLog = { console: [], pageErrors: [], failedRequests: [] };
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') log.console.push({ type: m.type(), text: m.text() });
  });
  page.on('pageerror', (e) => log.pageErrors.push(String(e)));
  page.on('requestfailed', (r) => log.failedRequests.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  return log;
}

/** Espera o player expor os ganchos e ficar pronto. */
export async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__vnbobo !== undefined, undefined, { timeout: 30_000 });
  await page.evaluate(() => (window.__vnbobo as { ready: Promise<void> }).ready);
}

/** Toca no centro de um elemento (toque de verdade, `touchscreen`). */
export async function tapSelector(page: Page, selector: string): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`elemento sem caixa: ${selector}`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** Toca num objeto do slide pelo ponto que o teste de toque confirma. */
export async function tapObject(page: Page, id: string): Promise<boolean> {
  const p = await page.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, id);
  if (!p) return false;
  await page.touchscreen.tap(p.x, p.y);
  return p.exact;
}

export async function currentSlide(page: Page): Promise<string | null> {
  return page.evaluate(() => window.__vnbobo?.slide() ?? null);
}

export async function waitSlide(page: Page, id: string, timeout = 15_000): Promise<void> {
  await page.waitForFunction((sid) => window.__vnbobo?.slide() === sid, id, { timeout, polling: 50 });
}

export async function waitScreen(page: Page, screen: string, timeout = 15_000): Promise<void> {
  await page.waitForFunction((s) => window.__vnbobo?.screen?.() === s, screen, { timeout, polling: 50 });
}

export interface LeakMetrics {
  listeners: number;
  nodes: number;
  documents: number;
  heapMB: number;
  windowListeners: number;
  documentListeners: number;
}

/** Métricas do Chromium depois de coletar o lixo (vazamento = número que só cresce). */
export async function leakMetrics(page: Page, cdp?: CDPSession): Promise<LeakMetrics> {
  const s = cdp ?? (await page.context().newCDPSession(page));
  await s.send('Performance.enable');
  await s.send('HeapProfiler.collectGarbage');
  await s.send('HeapProfiler.collectGarbage');
  const { metrics } = await s.send('Performance.getMetrics');
  const m = (name: string): number => metrics.find((x) => x.name === name)?.value ?? NaN;
  const countListeners = async (expr: string): Promise<number> => {
    const { result } = await s.send('Runtime.evaluate', { expression: expr });
    if (!result.objectId) return NaN;
    const { listeners } = await s.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
    return listeners.length;
  };
  return {
    listeners: m('JSEventListeners'),
    nodes: m('Nodes'),
    documents: m('Documents'),
    heapMB: m('JSHeapUsedSize') / (1024 * 1024),
    windowListeners: await countListeners('window'),
    documentListeners: await countListeners('document'),
  };
}
