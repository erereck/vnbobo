/**
 * Edge headless (`playwright-core`, `channel: 'msedge'` — NUNCA baixar navegadores): páginas do
 * player em `?still=`, uma por trabalhador, reaproveitadas entre slides (`__vnbobo.still(id)` em
 * vez de recarregar; recarrega a cada `reloadEvery` slides e depois de falha).
 * Para cada slide: monta, congela GIF/WebP animado, captura o palco 640×360, sonda o repouso e
 * a timeline, e junta o que o navegador registrou enquanto o slide estava na tela (console,
 * pedidos que falharam, `__vnbobo.errors()`).
 *
 * O código que roda NA página fica em `page.ts` (DOM), carregado por `loadPageFns`: este arquivo
 * não referencia o DOM (a CLI o checa sem a lib DOM).
 */
import type { SlideId } from '@vnbobo/format';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import type { SlideEvents } from './analyze.ts';
import { FIDELITY_DEFAULTS, SANITY_CONFIG } from './config.ts';
import { loadPageFns, type PageFns, type StaticProbe, type TimelineArgs, type TimelineProbe } from './probe-types.ts';

export interface CaptureJob {
  slideId: SlideId;
  mode: 'static' | 'end';
  /** Assets GIF/WebP animados usados no slide (congelados antes da captura). */
  animatedAssets: string[];
  /** Argumentos da sonda da timeline (`null` = slide sem efeitos visuais). */
  timeline: TimelineArgs | null;
}

export interface CaptureResult {
  slideId: SlideId;
  shot: Uint8Array | null;
  stat: StaticProbe | null;
  tl: TimelineProbe | null;
  events: SlideEvents;
  timings: { still: number; probe: number; timeline: number };
  frozen?: { frozen: number; failed: number };
}

export async function launchEdge(): Promise<Browser> {
  const { chromium } = await import('playwright-core');
  return chromium.launch({
    channel: FIDELITY_DEFAULTS.channel,
    headless: true,
    // sem gesto em captura: a mídia não pode travar o slide
    args: ['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars'],
  });
}

/** Contexto 640×360 (escala 1), como os renders do PowerPoint. */
export function newCaptureContext(browser: Browser): Promise<BrowserContext> {
  const vp = FIDELITY_DEFAULTS.viewport;
  return browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1 });
}

const emptyEvents = (): SlideEvents => ({ console: [], requests: [], errors: [] });

/** Pedidos cancelados pela própria troca de slide não são asset faltando. */
function benignFailure(text: string): boolean {
  return /ERR_ABORTED|NS_BINDING_ABORTED|cancel/i.test(text);
}

const firstLine = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? 'erro';

export class CaptureWorker {
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private loaded = false;
  private sinceReload = 0;
  private current: SlideEvents | null = null;
  private readonly orphan: SlideEvents = emptyEvents();
  private readonly browser: Browser;
  private readonly baseUrl: string;
  private readonly stage: { w: number; h: number };
  private readonly fns: PageFns;
  private readonly log: (m: string) => void;

  constructor(
    browser: Browser,
    baseUrl: string,
    stage: { w: number; h: number },
    fns: PageFns,
    log: (m: string) => void = () => undefined,
  ) {
    this.browser = browser;
    this.baseUrl = baseUrl;
    this.stage = stage;
    this.fns = fns;
    this.log = log;
  }

  private async ensurePage(): Promise<Page> {
    if (this.page) return this.page;
    this.context = await newCaptureContext(this.browser);
    const page = await this.context.newPage();
    page.on('console', (m) => {
      const type = m.type();
      if (type !== 'error' && type !== 'warning') return;
      (this.current ?? this.orphan).console.push({ type, text: m.text() });
    });
    page.on('pageerror', (e) => (this.current ?? this.orphan).console.push({ type: 'pageerror', text: String(e) }));
    page.on('requestfailed', (r) => {
      const failure = r.failure()?.errorText ?? 'falhou';
      if (benignFailure(failure)) return;
      (this.current ?? this.orphan).requests.push({ url: r.url(), status: 0, failure });
    });
    page.on('response', (r) => {
      if (r.status() >= 400) (this.current ?? this.orphan).requests.push({ url: r.url(), status: r.status() });
    });
    this.page = page;
    return page;
  }

  private async reload(): Promise<void> {
    await this.page?.close().catch(() => undefined);
    await this.context?.close().catch(() => undefined);
    this.page = null;
    this.context = null;
    this.loaded = false;
    this.sinceReload = 0;
  }

  async run(job: CaptureJob): Promise<CaptureResult> {
    if (this.sinceReload >= SANITY_CONFIG.reloadEvery) await this.reload();
    const f = this.fns;
    const events = emptyEvents();
    const result: CaptureResult = {
      slideId: job.slideId,
      shot: null,
      stat: null,
      tl: null,
      events,
      timings: { still: 0, probe: 0, timeline: 0 },
    };
    const page = await this.ensurePage();
    this.current = events;
    const t0 = performance.now();
    let errorsBefore = 0;
    try {
      if (!this.loaded) {
        const url = `${this.baseUrl}index.html?still=${encodeURIComponent(job.slideId)}&mode=${job.mode}`;
        await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
        await page.waitForFunction(f.pageHasHooks, null, { timeout: 30_000 });
        await page.evaluate(f.pageReady, SANITY_CONFIG.stillTimeoutMs);
        this.loaded = true;
      } else {
        errorsBefore = (await page.evaluate(f.pageErrors)).length;
        await page.evaluate(f.pageStill, { id: job.slideId, mode: job.mode, ms: SANITY_CONFIG.stillTimeoutMs });
      }
      this.sinceReload++;
      result.timings.still = performance.now() - t0;
      if (job.animatedAssets.length) result.frozen = await page.evaluate(f.pageFreezeAnimated, job.animatedAssets);
      // captura só o slide (o palco ocupa o viewport 16:9 inteiro)
      const vp = FIDELITY_DEFAULTS.viewport;
      const box = await page.evaluate(f.pageSlideRect);
      const clip = box && box.width > 0 ? box : { x: 0, y: 0, width: vp.w, height: vp.h };
      const png = await page.screenshot({ clip, type: 'png', animations: 'disabled' });
      result.shot = new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
      const t1 = performance.now();
      result.stat = await page.evaluate(f.pageStaticProbe, this.stage);
      result.timings.probe = performance.now() - t1;
      if (job.timeline) {
        const t2 = performance.now();
        try {
          result.tl = await page.evaluate(f.pageTimelineProbe, job.timeline);
        } catch (e) {
          result.tl = { ok: false, error: firstLine(e), groups: [], times: [], traces: {}, clips: [''], warnings: [] };
        }
        result.timings.timeline = performance.now() - t2;
      }
      events.errors.push(...(await page.evaluate(f.pageErrors)).slice(errorsBefore));
    } catch (e) {
      events.stillError = firstLine(e);
      this.log(`  ${job.slideId}: ${events.stillError}`);
      await this.reload();
    } finally {
      this.current = null;
    }
    return result;
  }

  async close(): Promise<void> {
    await this.reload();
  }
}

/** Distribui os trabalhos entre `n` trabalhadores (uma página cada). */
export async function captureAll(
  browser: Browser,
  baseUrl: string,
  jobs: readonly CaptureJob[],
  opts: {
    concurrency: number;
    stage: { w: number; h: number };
    log?: (m: string) => void;
    onResult: (r: CaptureResult) => Promise<void> | void;
  },
): Promise<void> {
  const fns = await loadPageFns();
  let next = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(opts.concurrency, jobs.length)) },
    () => new CaptureWorker(browser, baseUrl, opts.stage, fns, opts.log),
  );
  await Promise.all(
    workers.map(async (w) => {
      try {
        while (next < jobs.length) {
          const job = jobs[next++] as CaptureJob;
          await opts.onResult(await w.run(job));
        }
      } finally {
        await w.close();
      }
    }),
  );
}
