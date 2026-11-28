/**
 * Captura de slides parados pelo player DE VERDADE (F8.13a, F8_DESENHO §4): o servidor de prévia da CLI
 * (`startPreviewServer`, dados ao vivo da pasta do projeto) com o player CONSTRUÍDO (`resolvePlayerDist`, o mesmo do
 * `vnbobo fidelity`) e o Edge instalado (`playwright-core`, `channel: 'msedge'` — perfil temporário próprio, porta
 * livre). Cada página entra uma vez em `index.html?still=<slide>` e depois troca de slide pelo `__vnbobo.still` (sem
 * recarregar; recarrega a cada `reloadEvery` slides e depois de uma falha).
 *
 * Tudo que é aberto aqui é fechado em `close()` (servidor e navegador desta execução — nunca os de outros).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SlideId } from '@vnbobo/format';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { resolvePlayerDist } from '../../commands/build.ts';
import { CliError } from '../../config.ts';
import type { VnboboPaths } from '../../paths.ts';
import { startPreviewServer, type PreviewServer } from '../../server-preview.ts';
import { SHEET_CONFIG } from './config.ts';
import { pageErrors, pageHasHooks, pageProbe, pageReady, pageStill, type PageProbe } from './page.ts';

export interface Viewport {
  w: number;
  h: number;
}

export interface ShotJob {
  slide: SlideId;
  /** `null` = entrada assentada; número = o instante (ms) da entrada. */
  t: number | null;
  /** Sondar o palco (a folha de revisão). */
  probe?: boolean;
  /** Objetos escondidos antes da captura (o layout da fala, na miniatura da folha). */
  hide?: readonly string[];
  /** JPEG com esta qualidade (a miniatura da folha, codificada pelo próprio Edge); ausente = PNG. */
  jpeg?: number;
}

export interface ShotResult {
  slide: SlideId;
  /** A imagem (PNG, ou JPEG com `jpeg`). */
  png: Buffer | null;
  probe: PageProbe | null;
  /** Erro que impediu a captura. */
  error?: string;
  /** Erros do player / da página enquanto o slide estava montado. */
  errors: string[];
  /** Tempos (ms): montar o slide parado, capturar, sondar. */
  ms: { still: number; shot: number; probe: number };
}

/** O player construído: a pasta e a identidade (o `index.html` cita os pacotes com hash). */
export async function playerIdentity(
  paths: VnboboPaths,
  log: (m: string) => void,
): Promise<{ dir: string; id: string }> {
  const dist = await resolvePlayerDist(paths, log);
  const id = createHash('sha256')
    .update(readFileSync(join(dist.dir, 'index.html')))
    .digest('hex')
    .slice(0, 16);
  return { dir: dist.dir, id };
}

const firstLine = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('\n')[0] ?? 'erro';

class Worker {
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private loaded = false;
  private count = 0;
  private current: string[] | null = null;
  private readonly browser: Browser;
  private readonly baseUrl: string;
  private readonly viewport: Viewport;
  private readonly stage: Viewport;

  constructor(browser: Browser, baseUrl: string, viewport: Viewport, stage: Viewport) {
    this.browser = browser;
    this.baseUrl = baseUrl;
    this.viewport = viewport;
    this.stage = stage;
  }

  private async ensurePage(): Promise<Page> {
    if (this.page) return this.page;
    this.context = await this.browser.newContext({
      viewport: { width: this.viewport.w, height: this.viewport.h },
      deviceScaleFactor: 1,
    });
    const page = await this.context.newPage();
    page.on('pageerror', (e) => this.current?.push(`página: ${firstLine(e)}`));
    page.on('console', (m) => {
      if (m.type() === 'error') this.current?.push(`console: ${m.text().split('\n')[0] ?? ''}`);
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
    this.count = 0;
  }

  async run(job: ShotJob): Promise<ShotResult> {
    if (this.count >= SHEET_CONFIG.reloadEvery) await this.reload();
    const errors: string[] = [];
    const ms = { still: 0, shot: 0, probe: 0 };
    const result: ShotResult = { slide: job.slide, png: null, probe: null, errors, ms };
    const page = await this.ensurePage();
    this.current = errors;
    try {
      let t = performance.now();
      let before = 0;
      if (!this.loaded) {
        const url = `${this.baseUrl}index.html?still=${encodeURIComponent(job.slide)}&mode=end`;
        await page.goto(url, { waitUntil: 'load', timeout: SHEET_CONFIG.readyTimeoutMs });
        await page.waitForFunction(pageHasHooks, null, { timeout: SHEET_CONFIG.readyTimeoutMs });
        await page.evaluate(pageReady, SHEET_CONFIG.readyTimeoutMs);
        this.loaded = true;
      } else before = (await page.evaluate(pageErrors)).length;
      await page.evaluate(pageStill, {
        id: job.slide,
        t: job.t,
        ms: SHEET_CONFIG.stillTimeoutMs,
        hide: [...(job.hide ?? [])],
      });
      this.count++;
      ms.still = performance.now() - t;
      t = performance.now();
      result.png = await page.screenshot(
        job.jpeg !== undefined
          ? { type: 'jpeg', quality: job.jpeg, animations: 'disabled' }
          : { type: 'png', animations: 'disabled' },
      );
      ms.shot = performance.now() - t;
      t = performance.now();
      if (job.probe) result.probe = await page.evaluate(pageProbe, this.stage);
      ms.probe = performance.now() - t;
      errors.push(...(await page.evaluate(pageErrors)).slice(before));
    } catch (e) {
      result.error = firstLine(e);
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

/** Uma sessão de captura: servidor de prévia + Edge, com `concurrency` páginas. */
export class StillSession {
  private readonly server: PreviewServer;
  private readonly browser: Browser;
  readonly viewport: Viewport;
  private readonly stage: Viewport;

  private constructor(server: PreviewServer, browser: Browser, viewport: Viewport, stage: Viewport) {
    this.server = server;
    this.browser = browser;
    this.viewport = viewport;
    this.stage = stage;
  }

  static async open(opts: {
    id: string;
    paths: VnboboPaths;
    playerDir: string;
    viewport: Viewport;
    stage: Viewport;
  }): Promise<StillSession> {
    const server = await startPreviewServer(opts.id, {
      paths: opts.paths,
      port: 0,
      player: { static: opts.playerDir },
      log: () => undefined,
    });
    let browser: Browser;
    try {
      const { chromium } = await import('playwright-core');
      browser = await chromium.launch({
        channel: SHEET_CONFIG.channel,
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--mute-audio'],
      });
    } catch (e) {
      await server.close();
      throw new CliError('não consegui abrir o Microsoft Edge instalado (a captura usa o Edge, channel "msedge")', [
        firstLine(e),
      ]);
    }
    return new StillSession(server, browser, opts.viewport, opts.stage);
  }

  /** Captura os trabalhos em paralelo; `onResult` recebe cada um assim que sai (na ordem em que terminam). */
  async shootAll(
    jobs: readonly ShotJob[],
    onResult: (r: ShotResult, done: number) => Promise<void> | void,
    concurrency: number = SHEET_CONFIG.concurrency,
  ): Promise<void> {
    let next = 0;
    let done = 0;
    // cada página paga a partida do player e a 1ª carga dos assets: poucas capturas = poucas páginas
    const n = Math.max(1, Math.min(concurrency, Math.ceil(jobs.length / SHEET_CONFIG.jobsPerPage)));
    const workers = Array.from(
      { length: n },
      () => new Worker(this.browser, this.server.url, this.viewport, this.stage),
    );
    await Promise.all(
      workers.map(async (w) => {
        try {
          while (next < jobs.length) {
            const job = jobs[next++] as ShotJob;
            const r = await w.run(job);
            await onResult(r, ++done);
          }
        } finally {
          await w.close();
        }
      }),
    );
  }

  async close(): Promise<void> {
    // como nos outros comandos do Edge: o close pode travar com a máquina disputada — teto de 15 s cada. O timer do
    // teto é LIMPO quando o close termina antes (e não segura o processo): sem isso o `vnbobo` ficava 15 s pendurado
    // depois de imprimir o resumo (o bin usa process.exitCode, não process.exit).
    const capped = async (p: Promise<unknown>): Promise<void> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          p.catch(() => undefined),
          new Promise((r) => {
            timer = setTimeout(r, SHEET_CONFIG.closeCapMs);
            timer.unref?.();
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };
    await capped(this.browser.close());
    await capped(this.server.close());
  }
}
