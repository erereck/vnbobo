// @vitest-environment node
/**
 * F8 — fechamento da onda 2b (arquiteto de plantão): o e2e CURTO de integração das telas novas do jogador, no
 * Microsoft Edge, num SITE DE VERDADE (`buildSite` da CLI + o player de PRODUÇÃO), com os ganchos da 2b ligados no
 * `app.ts`/`game-runtime.ts` (nenhum plugin de teste). Projeto SINTÉTICO: a fixture `vn` + um título desenhado
 * (`launcher`), um capítulo com aviso de conteúdo e uma faixa de 1 s de silêncio (WAV gerado aqui).
 *
 * Roteiro: título desenhado (o nativo nunca aparece; "Sair" AUSENTE no site; Continuar desabilitado) → Novo jogo →
 * aviso de conteúdo (Continuar) → Auto parando no `autoStop` → Salvar (Pausa › Salvar › espaço 1) → título →
 * Capítulos › Revisitar (sem aviso de novo; nada gravado) → fim da revisita volta ao título → Continuar intacto (mesmo
 * slide, mesmas variáveis) → Configurações (alto contraste troca a paleta, reduzir movimento marca a raiz, volume
 * geral grava) → 0 erro de console/HTTP. Servidor na faixa do plantão (6150–6159).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { REPO_ROOT, buildPlayerOnce, launchEdge, waitReady, waitScreen, waitSlide, watchPage } from './support/edge.ts';

const PORTS = [6151, 6152, 6153, 6154, 6155, 6156, 6157, 6158, 6159];
const ID = 'plantao-2b';
const TITLE = 'menu.s1';
const B = { cont: 'menu.s1/1', newGame: 'menu.s1/2', chapters: 'menu.s1/3', settings: 'menu.s1/4', quit: 'menu.s1/5' };
const WARNING = 'Este capítulo tem uma cena de tempestade com trovões altos.';

const temps: string[] = [];
const temp = (p: string): string => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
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
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

function titleButton(id: string, label: string, y: number, click: Action[], extra: Partial<SceneObject> = {}) {
  return {
    id,
    name: label,
    kind: 'shape',
    x: 330,
    y,
    w: 300,
    h: 72,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#2E4A7A' },
    text: {
      insets: { l: 7, t: 3, r: 7, b: 3 },
      anchor: 'ctr',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ align: 'ctr', runs: [{ text: label, font: 'Arimo', size: 22, bold: true, color: '#FFFFFF' }] }],
    },
    on: { click },
    ui: true,
    ...extra,
  } as SceneObject;
}

function titleSlide(): Slide {
  return {
    id: TITLE,
    name: 'Título',
    hidden: false,
    background: { type: 'solid', color: '#141A26' },
    objects: [
      titleButton(B.cont, 'Continuar', 20, [{ do: 'load', slot: 'latest' }], { enabledWhen: 'hasSave()' }),
      titleButton(B.newGame, 'Novo jogo', 120, [{ do: 'newGame' }]),
      titleButton(B.chapters, 'Capítulos', 220, [{ do: 'menu', menu: 'chapters' }]),
      titleButton(B.settings, 'Configurações', 320, [{ do: 'menu', menu: 'settings' }]),
      titleButton(B.quit, 'Sair', 420, [{ do: 'menu', menu: 'quit' }]),
    ],
    choices: { items: [B.cont, B.newGame, B.chapters, B.settings, B.quit] },
    advance: { onClick: false },
  } as Slide;
}

const speech = (id: string, text: string, extra: Partial<Slide> = {}): Slide =>
  ({
    id,
    hidden: false,
    kind: 'dialogue',
    layout: 'fala',
    background: { type: 'solid', color: '#E8EEF4' },
    objects: [],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    line: { speaker: 'ana', runs: [{ text }] },
    ...extra,
  }) as Slide;

function storySlides(): Slide[] {
  return [
    speech('cap1.s1', 'Bom dia! Vamos andar até a biblioteca.', {
      onEnter: [{ do: 'setVar', name: 'passos', op: 'add', value: '1' }],
    }),
    speech('cap1.s2', 'O céu escureceu de repente.'),
    speech('cap1.s3', 'Um momento importante: o Auto para aqui.', {
      autoStop: true,
      // PE41: o Revisitar só vale para capítulo CONCLUÍDO — o teste conclui o cap1 por este objeto (passo 4)
      objects: [
        {
          id: 'cap1.s3/90',
          name: 'Concluir',
          kind: 'shape',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          geometry: { preset: 'rect' },
          fill: { type: 'none' },
          on: { click: [{ do: 'completeChapter', chapter: 'cap1' }] },
        } as SceneObject,
      ],
    }),
    speech('cap1.s4', 'Fim do capítulo.', {
      advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'endShow' }] },
    }),
  ];
}

/** WAV PCM 8 bits, 8 kHz, mono, `seconds` de silêncio. */
function silentWav(seconds: number): Buffer {
  const n = 8000 * seconds;
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  b.fill(128, 44);
  return b;
}

function writeSection(dir: string, chapter: string, slides: Slide[]): void {
  mkdirSync(join(dir, 'chapters', chapter), { recursive: true });
  const sec = { format: 'novelo/1', chapter, section: 'main', slides } as SectionFile;
  writeFileSync(join(dir, 'chapters', chapter, 'main.json'), JSON.stringify(sec));
}

let site: { url: string; server: Server } | null = null;
let browser: Browser | null = null;

async function listen(server: Server): Promise<number> {
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      server.once('error', () => done(false));
      server.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) return port;
  }
  throw new Error('portas 6151–6159 ocupadas');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const root = temp('vnbobo-e2e-plantao2b-');
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, ID);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/vn'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  p.id = ID;
  p.title = 'Integração da onda 2b';
  const audio = 'ab'.repeat(8);
  const wav = silentWav(1);
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'assets', `${audio}.wav`), wav);
  p.assets[audio] = {
    kind: 'audio',
    mime: 'audio/wav',
    file: `assets/${audio}.wav`,
    bytes: wav.length,
    durationMs: 1000,
    originalName: 'silencio.wav',
    origin: [{ file: 'sintetico', part: 'silencio.wav' }],
  } as Project['assets'][string];
  p.tracks = [{ id: 'Silencio', asset: audio, loop: true }];
  p.variables = [...(p.variables ?? []), { name: 'passos', type: 'number', scope: 'series', initial: 0 }];
  const story = storySlides();
  p.chapters = [
    {
      id: 'menu',
      title: 'Menu',
      start: TITLE,
      kind: 'launcher',
      sections: [{ id: 'main', title: 'Menu', file: 'chapters/menu/main.json', slides: [TITLE] }],
    },
    {
      id: 'cap1',
      title: 'A biblioteca',
      start: 'cap1.s1',
      kind: 'story',
      contentWarning: WARNING,
      sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap1/main.json', slides: story.map((s) => s.id) }],
    },
  ] as Project['chapters'];
  p.start = 'cap1.s1';
  p.titleSlide = TITLE;
  p.player = {
    ...p.player,
    theme: {
      colors: {
        bg: '#101418',
        surface: '#1A2028',
        surfaceRaised: '#26303C',
        text: '#F2F2F2',
        textMuted: '#C8CCD2',
        accent: '#7FB2FF',
        focus: '#FFD54A',
        danger: '#FF9E9E',
        contrast: {
          bg: '#000000',
          surface: '#000000',
          surfaceRaised: '#141414',
          text: '#FFFFFF',
          textMuted: '#E6E6E6',
          accent: '#FFFF00',
          focus: '#00FFFF',
          danger: '#FFB4B4',
        },
      },
    },
  };
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  rmSync(join(dir, 'chapters', 'cena'), { recursive: true, force: true });
  writeSection(dir, 'menu', [titleSlide()]);
  writeSection(dir, 'cap1', story);
  const r = await buildSite(ID, {
    paths,
    playerDist: playerDir,
    engine: { version: '0.0.0' },
    now: () => new Date('2026-10-28T12:00:00.000Z'),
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
  site = { url: `http://127.0.0.1:${await listen(server)}/`, server };
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((ok) => (site ? site.server.close(() => ok()) : ok()));
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}, 120_000);

const slideNow = (page: Page): Promise<string | null | undefined> => page.evaluate(() => window.__vnbobo?.slide());
const viewHas = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((oid) => window.__vnbobo?.game?.()?.view?.get(oid) !== undefined, id);
async function clickObject(page: Page, id: string): Promise<void> {
  const p = await page.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, id);
  if (!p) throw new Error(`objeto sem ponto: ${id}`);
  await page.mouse.click(p.x, p.y);
}
const click = (page: Page, action: string): Promise<void> => page.click(`[data-nv-action="${action}"]`);
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const rootStyle = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector<HTMLElement>('.nvp-themed')?.style.cssText ?? '');

describe('F8 onda 2b — integração das telas do jogador (Edge, build de produção)', () => {
  it('título desenhado → aviso → Auto/autoStop → salvar → revisita → Continuar → Configurações; Sair ausente', async (t) => {
    if (!browser || !site) return t.skip();
    const ctx = await browser.newContext({ viewport: { width: 800, height: 360 }, serviceWorkers: 'block' });
    await ctx.addInitScript(`
      window.__nativeTitle = 0;
      new MutationObserver(() => {
        if (document.querySelector('.nvp-title-menu-screen')) window.__nativeTitle++;
      }).observe(document, { childList: true, subtree: true });
    `);
    const page = await ctx.newPage();
    const log = watchPage(page);
    const http: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) http.push(`${r.status()} ${r.url()}`);
    });
    const report: Record<string, unknown> = {};
    try {
      // 1. título desenhado: Continuar desabilitado; "Sair" nem monta no site (sem capabilities.quit)
      await page.goto(`${site.url}?seed=plantao2b`);
      await waitReady(page);
      await click(page, 'tap-to-play');
      await waitSlide(page, TITLE);
      expect(await viewHas(page, B.newGame)).toBe(true);
      expect(await viewHas(page, B.quit)).toBe(false);
      expect(await page.locator('[data-nv-action="exit-game"]').count()).toBe(0);
      expect(
        await page.evaluate((id) => window.__vnbobo?.game?.()?.view?.get(id)?.el.getAttribute('aria-disabled'), B.cont),
      ).toBe('true');

      // 2. Novo jogo → aviso de conteúdo (diálogo com foco no Continuar; o jogo seguro)
      await clickObject(page, B.newGame);
      await waitSlide(page, 'cap1.s1');
      await page.waitForSelector('[role="dialog"][data-nv-warning="cap1"]');
      expect(await page.textContent('[role="dialog"][data-nv-warning="cap1"]')).toContain(WARNING);
      expect(await page.evaluate(() => document.activeElement?.getAttribute('data-nv-action'))).toBe(
        'warning-continue',
      );
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.paused)).toBe(true);
      await click(page, 'warning-continue');
      await page.waitForSelector('[role="dialog"][data-nv-warning]', { state: 'detached' });

      // 3. Auto: anda sozinho e PARA no autoStop (cap1.s3), mesmo esperando
      // (celular/tela baixa: o menu rápido abre pelo botão ⋯)
      if ((await page.locator('[data-nv-action="quick-auto"]').count()) === 0) await click(page, 'quick-menu');
      await click(page, 'quick-auto');
      await waitSlide(page, 'cap1.s3');
      await pause(2500);
      expect(await slideNow(page)).toBe('cap1.s3');
      const vnState = await page.evaluate(() => window.__vnbobo?.vn?.());
      report['autoLog'] = vnState?.autoLog;

      // PE41: o cap1 concluído no perfil (uma partida anterior) — senão o Revisitar fica desligado
      await page.waitForFunction(
        () => {
          const g = window.__vnbobo?.game?.();
          if (g?.evaluate('completed("cap1")') === true) return true;
          g?.input({ type: 'click', object: 'cap1.s3/90', t: performance.now() });
          return false;
        },
        null,
        { timeout: 10_000, polling: 100 },
      );
      // 4. Salvar pela pausa (espaço 1, vazio: sem confirmação)
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-nv-action="save"]');
      await click(page, 'save');
      await page.waitForSelector('[data-nv-action="slot-1"]');
      await click(page, 'slot-1');
      await page.waitForSelector('[data-nv-action="slot-1"]', { state: 'detached' });
      const campaign = await page.evaluate(() => {
        const g = window.__vnbobo?.game?.();
        return { slide: g?.slide?.id, vars: JSON.parse(JSON.stringify(g?.state.vars ?? {})) as unknown };
      });
      expect(campaign.slide).toBe('cap1.s3');

      // 5. Sair para o título (pausa) → o título DESENHADO, com o Continuar já habilitado
      await page.waitForSelector('[data-nv-action="quit"]');
      await click(page, 'quit');
      await waitSlide(page, TITLE);
      await page.waitForFunction(
        (id) => window.__vnbobo?.game?.()?.view?.get(id)?.el.getAttribute('aria-disabled') !== 'true',
        B.cont,
      );

      // 6. Capítulos › Revisitar o cap1: sem aviso de novo (já visto), revisita ativa, nada gravado
      await clickObject(page, B.chapters);
      await waitScreen(page, 'chapters');
      await page.waitForSelector('[data-nv-action="chapter-start-cap1"]');
      expect(await page.textContent('[data-nv-action="chapter-start-cap1"]')).toBe('Revisitar');
      await click(page, 'chapter-start-cap1');
      await waitSlide(page, 'cap1.s1');
      await pause(300);
      expect(await page.locator('[role="dialog"][data-nv-warning]').count()).toBe(0);
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.replayState?.().active)).toBe(true);
      // 7. a revisita até o fim (toques no palco) volta ao título
      for (let i = 0; i < 8 && (await slideNow(page)) !== TITLE; i++) {
        const before = await slideNow(page);
        const fp = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
        if (fp) await page.mouse.click(fp.x, fp.y);
        await page.waitForFunction((s) => window.__vnbobo?.slide() !== s, before, { timeout: 8000 }).catch(() => {});
      }
      await waitSlide(page, TITLE);
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.replayState?.().active)).toBe(false);

      // 8. Continuar: a campanha intacta (mesmo slide, mesmas variáveis)
      await clickObject(page, B.cont);
      await waitSlide(page, campaign.slide as string);
      const after = await page.evaluate(() => JSON.parse(JSON.stringify(window.__vnbobo?.game?.()?.state.vars ?? {})));
      expect(after).toEqual(campaign.vars);

      // 9. Configurações (pela pausa): alto contraste, reduzir movimento, volume geral
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-nv-action="settings"]');
      await click(page, 'settings');
      await page.waitForSelector('.nvp-settings-screen');
      const before = await rootStyle(page);
      await click(page, 'high-contrast');
      await page.waitForFunction(
        (b) => document.querySelector<HTMLElement>('.nvp-themed')?.style.cssText !== b,
        before,
      );
      report['contrastChanged'] = (await rootStyle(page)) !== before;
      await click(page, 'reduce-motion');
      await page.waitForSelector('[data-nv-motion="reduced"]', { state: 'attached' });
      await page.evaluate(() => {
        const r = document.querySelector<HTMLInputElement>('[data-nv-action="volume-master"]');
        if (!r) throw new Error('sem o volume geral');
        r.value = '40';
        r.dispatchEvent(new Event('input', { bubbles: true }));
        r.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(await page.locator('[data-nv-action="volume-music"]').count()).toBe(1);
      // recarregar: as três preferências voltam
      await pause(600);
      await page.reload();
      await waitReady(page);
      await click(page, 'tap-to-play');
      await waitSlide(page, TITLE);
      expect(await page.locator('[data-nv-motion="reduced"]').count()).toBeGreaterThan(0);
      await clickObject(page, B.settings);
      await page.waitForSelector('.nvp-settings-screen');
      expect(await page.inputValue('[data-nv-action="volume-master"]')).toBe('40');
      expect(await page.isChecked('[data-nv-action="high-contrast"]')).toBe(true);
      expect(await viewHas(page, B.quit)).toBe(false);

      // 10. nunca o título nativo; 0 erro de console/HTTP
      expect(await page.evaluate(() => (window as unknown as { __nativeTitle: number }).__nativeTitle)).toBe(0);
      report['console'] = log.console;
      report['http'] = http;
      expect(log.pageErrors).toEqual([]);
      expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
      expect(log.failedRequests).toEqual([]);
      expect(http).toEqual([]);
    } finally {
      console.info(`[plantão 2b] ${JSON.stringify(report)}`);
      await ctx.close();
    }
  }, 180_000);
});
