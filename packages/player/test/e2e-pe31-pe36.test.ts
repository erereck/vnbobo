// @vitest-environment node
/**
 * Depois da F8 — PE36 e a parte do player do PE31 no Microsoft Edge, num SITE DE VERDADE (`buildSite` da CLI sobre uma
 * cópia SINTÉTICA da fixture `minimal` + o título desenhado de `f8-title-fixture.ts` com um botão "Gravar" + uma PAUSA
 * DESENHADA sintética no capítulo `launcher` — PE35), player de PRODUÇÃO, IndexedDB real. Servidor na faixa de portas
 * da trilha PLAYER (6710–6719); o Edge com o perfil temporário próprio do Playwright.
 *
 * PE36 (1280×720 com mouse e teclado; 800×360 Android emulado com toques): no título desenhado, `[data-nv-action]`
 * visíveis de `pause`/`quick-menu` = 0; Esc não pausa; F5 e a ação `save` de um botão não escrevem slot nenhum (aviso
 * "No título não há o que gravar"); no slide de história, ❚❚ e ≡ como antes.
 * PE31 (1280×720): o botão `save { slot: 'quick' }` da pausa desenhada grava o slide de BAIXO no slot `quick` com o
 * aviso "Gravação rápida feita"; `menu: title, confirm` → diálogo nativo (`alertdialog`, foco no "Não", botões ≥ 44 px,
 * texto pt-BR); Esc = Não (a pausa continua aberta no mesmo slide); Sim = título; `newGame confirm` idem; sem
 * `confirm` = sem diálogo. A pergunta é feita pelo INTÉRPRETE (trilha RUNTIME): sem ela ligada ainda, essa parte é pulada
 * e registrada.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapObject,
  waitReady,
  waitSlide,
  watchPage,
} from './support/edge.ts';

/** A pergunta do `confirm` já está no intérprete (trilha RUNTIME)? */
const RUNTIME_CONFIRM = /\.confirm\b/.test(
  readFileSync(resolve(REPO_ROOT, 'packages/runtime/src/core/actions.ts'), 'utf8'),
);
const PORTS = [6710, 6711, 6712, 6713, 6714, 6715, 6716, 6717, 6718, 6719];
const TITLE_SAVE_TEXT = 'No título não há o que gravar';
const QUICK_SAVED_TEXT = 'Gravação rápida feita';
const SAVE_BTN = 'menu.s1/9';
const PAUSE = 'menu.s2';
const P = {
  resume: 'menu.s2/1',
  titleConfirm: 'menu.s2/2',
  newGameConfirm: 'menu.s2/3',
  quickSave: 'menu.s2/4',
  titlePlain: 'menu.s2/5',
} as const;

const temps: string[] = [];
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
let site: { url: string; server: Server } | null = null;
let browser: Browser | null = null;

function shape(id: string, label: string, x: number, y: number, click: Action[]): SceneObject {
  return {
    id,
    name: label,
    kind: 'shape',
    x,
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
  } as SceneObject;
}

/** A pausa desenhada sintética (capítulo `launcher` — PE35). */
function pauseSection(): SectionFile {
  const slide = {
    id: PAUSE,
    name: 'Pausa',
    hidden: false,
    background: { type: 'solid', color: '#10141C' },
    objects: [
      shape(P.resume, 'Continuar', 330, 20, [{ do: 'resume' }]),
      shape(P.titleConfirm, 'Título?', 330, 120, [{ do: 'menu', menu: 'title', confirm: true } as Action]),
      shape(P.newGameConfirm, 'Novo jogo?', 330, 220, [{ do: 'newGame', confirm: true } as Action]),
      shape(P.quickSave, 'Gravar rápido', 330, 320, [{ do: 'save', slot: 'quick' }]),
      shape(P.titlePlain, 'Título', 330, 420, [{ do: 'menu', menu: 'title' }]),
    ],
    advance: { onClick: false },
  } as Slide;
  return { format: 'novelo/1', chapter: 'menu', section: 'p', slides: [slide] } as SectionFile;
}

async function listen(server: Server): Promise<number> {
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      server.once('error', () => done(false));
      server.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) return port;
  }
  throw new Error('portas 6710–6719 ocupadas');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-e2e-pe36-'));
  temps.push(root);
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, 'pe36-sintetico');
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const project = withDesignedTitle(JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project);
  project.id = 'pe36-sintetico';
  const menu = project.chapters[0];
  if (!menu) throw new Error('sem capítulo menu');
  menu.sections.push({ id: 'p', title: 'Pausa', file: 'chapters/menu/p.json', slides: [PAUSE] });
  for (const c of project.chapters) if (c.kind !== 'launcher') c.pauseSlide = PAUSE;
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
  mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
  const title = titleSection();
  title.slides[0]?.objects.push(shape(SAVE_BTN, 'Gravar', 640, 30, [{ do: 'save', slot: '2' }]));
  writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(title));
  writeFileSync(join(dir, 'chapters', 'menu', 'p.json'), JSON.stringify(pauseSection()));
  const r = await buildSite('pe36-sintetico', {
    paths,
    playerDist: playerDir,
    engine: { version: '0.0.0' },
    now: () => new Date('2026-10-30T12:00:00.000Z'),
  }).catch((e: unknown) => {
    const issues = (e as { issues?: readonly string[] }).issues ?? [];
    throw new Error([e instanceof Error ? e.message : String(e), ...issues].join('\n'));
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
  const port = await listen(server);
  site = { url: `http://127.0.0.1:${port}/`, server };
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((ok) => (site ? site.server.close(() => ok()) : ok()));
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}, 120_000);

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** `[data-nv-action]` VISÍVEIS (com caixa na tela) de `pause`/`quick-menu`. */
const floating = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-nv-action="pause"], [data-nv-action="quick-menu"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return !el.hidden && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      })
      .map((el) => el.dataset['nvAction'] ?? '?')
      .sort(),
  );

/** Os saves gravados no IndexedDB (todos os bancos, loja `kv`): chave → slide. */
const saves = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(async () => {
    const out: Record<string, string> = {};
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue;
      const db = await new Promise<IDBDatabase>((ok, ko) => {
        const r = indexedDB.open(info.name as string);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      });
      if (db.objectStoreNames.contains('kv')) {
        const all = await new Promise<[IDBValidKey[], unknown[]]>((ok, ko) => {
          const t = db.transaction('kv', 'readonly').objectStore('kv');
          const k = t.getAllKeys();
          const v = t.getAll();
          v.onsuccess = () => ok([k.result, v.result]);
          v.onerror = () => ko(v.error);
        });
        all[0].forEach((key, i) => {
          const val = all[1][i] as { slotId?: unknown; slideId?: unknown } | null;
          if (val && typeof val === 'object' && typeof val.slotId === 'string' && typeof val.slideId === 'string')
            out[String(key)] = val.slideId;
        });
      }
      db.close();
    }
    return out;
  });

const toast = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.querySelector('.nvp-toast')?.textContent ?? null);
const waitToast = (page: Page, text: string): Promise<unknown> =>
  page.waitForFunction((t) => document.querySelector('.nvp-toast')?.textContent === t, text, {
    timeout: 5000,
    polling: 30,
  });
const paused = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.__vnbobo?.game?.()?.paused);

async function clickObject(page: Page, id: string): Promise<void> {
  const p = await page.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, id);
  if (!p) throw new Error(`objeto sem ponto: ${id}`);
  await page.mouse.click(p.x, p.y);
}

/** Medições do diálogo de confirmação aberto. */
const confirmInfo = (page: Page) =>
  page.evaluate(() => {
    const d = document.querySelector<HTMLElement>('[role="alertdialog"]');
    if (!d) return null;
    const id = d.getAttribute('aria-labelledby') ?? '';
    const btns = [...d.querySelectorAll<HTMLElement>('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { action: b.dataset['nvAction'], text: b.textContent, w: r.width, h: r.height };
    });
    return {
      title: document.getElementById(id)?.textContent ?? null,
      focus: (document.activeElement as HTMLElement | null)?.dataset['nvAction'] ?? null,
      modal: d.getAttribute('aria-modal'),
      btns,
    };
  });

async function openPause(page: Page): Promise<void> {
  await page.click('[data-nv-action="pause"]');
  await page.waitForFunction(
    (id) => window.__vnbobo?.game?.()?.paused === true && window.__vnbobo?.game?.()?.view?.get(id) !== undefined,
    P.titleConfirm,
    { timeout: 10_000, polling: 30 },
  );
  await pause(150);
}

describe('PE36/PE31 no Edge — título desenhado e confirmação nativa', () => {
  it('1280×720: título sem ❚❚/≡, Esc/F5/ação save; pausa desenhada: gravar rápido, confirm Sim/Não, sem confirm', async (t) => {
    if (!browser || !site) return t.skip();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const log = watchPage(page);
    try {
      await page.goto(`${site.url}?seed=pe36`);
      await waitReady(page);
      await page.click('[data-nv-action="tap-to-play"]');
      await waitSlide(page, TITLE);
      await pause(300);
      // PE36: nenhum botão flutuante no título (antes: ❚❚ e ≡)
      expect(await floating(page)).toEqual([]);
      await page.keyboard.press('Escape');
      await pause(300);
      expect(await paused(page)).toBe(false);
      // correção final: o Voltar do Android (popstate) no título também não pausa — a regra da raiz
      await page.evaluate(() => history.back());
      await waitToast(page, 'Aperte Voltar de novo para sair');
      expect(await paused(page)).toBe(false);
      expect(await page.locator('.nvp-pause').count()).toBe(0);
      await page.evaluate(() => {
        document.querySelector('.nvp-toast')?.remove();
        // a sentinela do histórico de volta (o 2º Voltar sairia da página)
        history.pushState({ novelo: true }, '');
      });
      const before = await saves(page);
      await page.keyboard.press('F5');
      await waitToast(page, TITLE_SAVE_TEXT);
      await page.evaluate(() => document.querySelector('.nvp-toast')?.remove());
      await clickObject(page, SAVE_BTN);
      await waitToast(page, TITLE_SAVE_TEXT);
      await pause(300);
      expect(await saves(page)).toEqual(before);
      expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(TITLE);
      // a história: ❚❚ e ≡ como antes
      await clickObject(page, TITLE_BUTTONS.newGame);
      await waitSlide(page, 'demo.s256');
      await page.waitForFunction(
        () =>
          document.querySelectorAll('[data-nv-action="pause"], [data-nv-action="quick-menu"]:not([hidden])').length ===
          2,
        undefined,
        { timeout: 5000 },
      );
      expect(await floating(page)).toEqual(['pause', 'quick-menu']);
      await page.evaluate(() => window.__vnbobo?.goto('demo.s257'));
      await waitSlide(page, 'demo.s257');
      // PE31: gravar rápido pelo botão da pausa desenhada = o slide de BAIXO no slot quick + o aviso
      await openPause(page);
      await clickObject(page, P.quickSave);
      await waitToast(page, QUICK_SAVED_TEXT);
      const after = await saves(page);
      const quickKey = Object.keys(after).find((k) => /quick/.test(k));
      expect(quickKey, JSON.stringify(after)).toBeDefined();
      expect(after[quickKey as string]).toBe('demo.s257');
      expect(await paused(page)).toBe(true);
      if (!RUNTIME_CONFIRM) {
        t.annotate?.('PE31: o `confirm` ainda não está no intérprete (trilha RUNTIME) — Sim/Não não conferidos');
      } else {
        // menu title + confirm: diálogo; Esc = Não → a pausa continua aberta no MESMO slide
        await clickObject(page, P.titleConfirm);
        await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
        const info = await confirmInfo(page);
        expect(info?.title).toBe('Voltar ao título?');
        expect(info?.focus).toBe('confirm-cancel');
        expect(info?.modal).toBe('true');
        expect(info?.btns.map((b) => b.text)).toEqual(['Não', 'Sim']);
        for (const b of info?.btns ?? []) expect(Math.min(b.w, b.h)).toBeGreaterThanOrEqual(44);
        await page.keyboard.press('Escape');
        await page.waitForSelector('[role="alertdialog"]', { state: 'detached', timeout: 5000 });
        await pause(300);
        expect(await paused(page)).toBe(true);
        expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('demo.s257');
        expect(await page.evaluate((id) => window.__vnbobo?.game?.()?.view?.get(id) !== undefined, P.resume)).toBe(
          true,
        );
        // correção final: o Voltar do Android com a pergunta aberta = Não — a pausa continua aberta
        await clickObject(page, P.titleConfirm);
        await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
        await page.evaluate(() => {
          if ((history.state as { novelo?: boolean } | null)?.novelo !== true) history.pushState({ novelo: true }, '');
          history.back();
        });
        await page.waitForSelector('[role="alertdialog"]', { state: 'detached', timeout: 5000 });
        await pause(300);
        expect(await paused(page)).toBe(true);
        expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('demo.s257');
        // "Não" pelo clique também
        await clickObject(page, P.titleConfirm);
        await page.waitForSelector('[data-nv-action="confirm-cancel"]', { timeout: 5000 });
        await page.click('[data-nv-action="confirm-cancel"]');
        await page.waitForSelector('[role="alertdialog"]', { state: 'detached', timeout: 5000 });
        await pause(200);
        expect(await paused(page)).toBe(true);
        // Sim = o título
        await clickObject(page, P.titleConfirm);
        await page.waitForSelector('[data-nv-action="confirm-ok"]', { timeout: 5000 });
        await page.click('[data-nv-action="confirm-ok"]');
        await waitSlide(page, TITLE);
        // newGame confirm: Não fica; Sim começa de novo
        await clickObject(page, TITLE_BUTTONS.cont);
        await page.waitForFunction(() => window.__vnbobo?.slide()?.startsWith('demo.') === true, undefined, {
          timeout: 10_000,
        });
        await page.evaluate(() => window.__vnbobo?.goto('demo.s257'));
        await waitSlide(page, 'demo.s257');
        await openPause(page);
        await clickObject(page, P.newGameConfirm);
        await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
        expect((await confirmInfo(page))?.title).toBe('Começar um jogo novo?');
        await page.keyboard.press('Escape');
        await page.waitForSelector('[role="alertdialog"]', { state: 'detached', timeout: 5000 });
        await pause(200);
        expect(await paused(page)).toBe(true);
        expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('demo.s257');
        await clickObject(page, P.newGameConfirm);
        await page.waitForSelector('[data-nv-action="confirm-ok"]', { timeout: 5000 });
        await page.click('[data-nv-action="confirm-ok"]');
        await waitSlide(page, 'demo.s256');
        await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false, undefined, { timeout: 5000 });
      }
      // sem confirm: sem diálogo, direto ao título
      if (await page.evaluate(() => window.__vnbobo?.slide() === 'demo.s256' && !window.__vnbobo?.game?.()?.paused))
        await openPause(page);
      let dialogs = 0;
      await page.exposeFunction('__pe31dialog', () => dialogs++);
      await page.evaluate(() =>
        new MutationObserver(() => {
          if (document.querySelector('[role="alertdialog"]'))
            (window as unknown as { __pe31dialog(): void }).__pe31dialog();
        }).observe(document.body, { childList: true, subtree: true }),
      );
      await clickObject(page, P.titlePlain);
      await waitSlide(page, TITLE);
      await pause(200);
      expect(dialogs).toBe(0);
      expect(await floating(page)).toEqual([]);
      expect(await toast(page)).not.toBe('Jogo salvo');
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 180_000);

  it('Android 800×360 (toques): título sem ❚❚/≡, F5/ação save sem slot; história com ❚❚ e ≡', async (t) => {
    if (!browser || !site) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    try {
      await page.goto(`${site.url}?seed=pe36a`);
      await waitReady(page);
      const tap = await page.locator('[data-nv-action="tap-to-play"]').boundingBox();
      if (!tap) throw new Error('sem "Toque para jogar"');
      await page.touchscreen.tap(tap.x + tap.width / 2, tap.y + tap.height / 2);
      await waitSlide(page, TITLE);
      await pause(300);
      expect(await floating(page)).toEqual([]);
      const before = await saves(page);
      await tapObject(page, SAVE_BTN);
      await waitToast(page, TITLE_SAVE_TEXT);
      await pause(300);
      expect(await saves(page)).toEqual(before);
      expect(await paused(page)).toBe(false);
      // correção final: o Voltar do Android no título — sem pausa nativa
      await page.evaluate(() => history.back());
      await waitToast(page, 'Aperte Voltar de novo para sair');
      expect(await paused(page)).toBe(false);
      expect(await page.locator('.nvp-pause').count()).toBe(0);
      await page.evaluate(() => history.pushState({ novelo: true }, ''));
      await tapObject(page, TITLE_BUTTONS.newGame);
      await waitSlide(page, 'demo.s256');
      await page.waitForFunction(
        () =>
          document.querySelectorAll('[data-nv-action="pause"], [data-nv-action="quick-menu"]:not([hidden])').length ===
          2,
        undefined,
        { timeout: 5000 },
      );
      expect(await floating(page)).toEqual(['pause', 'quick-menu']);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 120_000);
});
