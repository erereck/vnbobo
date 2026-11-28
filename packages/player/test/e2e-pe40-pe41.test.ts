// @vitest-environment node
/**
 * Depois da F8 — PE40 e PE41 (parte do player) no Microsoft Edge, num SITE DE VERDADE (`buildSite` da CLI sobre cópias
 * SINTÉTICAS da fixture `minimal`), player de PRODUÇÃO, IndexedDB real. Servidor na faixa da trilha PLAYER desta
 * rodada (6830–6849); o Edge com o perfil temporário próprio do Playwright. 1280×720 (mouse e teclado) e 800×360
 * (Android emulado).
 *
 * PE40 (`pe40-fixture.ts`: título desenhado + uma TELA DE MENU no capítulo `launcher`):
 * - na tela de menu: F5 → aviso "Nesta tela não há o que gravar" e nenhum slot novo; o "Gravar rápido" do ≡ e o Salvar
 *   da pausa nativa desligados; na história: tudo igual (F5 grava, ≡ e Salvar ligados);
 * - um quick ANTIGO na tela (gravado pelo build "de antes" — o mesmo projeto com `saveable: true` no `launcher`,
 *   servido em `/antes/` na MESMA origem) e um save de história mais velho: no build de agora, F9 no título NÃO abre a
 *   tela (fica no título) e o Continuar do título vai à história.
 * PE41 (título nativo, capítulos c1/c2 sintéticos): com partida (save em c2) e c1 concluído no perfil, Capítulos ›
 * `chapter-start-c1` "Revisitar" ligado; `chapter-start-c2` desligado com a nota "Revisitar abre quando o capítulo for
 * concluído"; botões ≥ 44 px; sem partida, "Começar" ligado.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import { TITLE, TITLE_BUTTONS } from './f8-title-fixture.ts';
import { MENU_SCREEN, menuSection, withMenuScreen } from './pe40-fixture.ts';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  waitReady,
  waitScreen,
  waitSlide,
} from './support/edge.ts';

const PORTS = [6830, 6831, 6832, 6833, 6834, 6835, 6836, 6837, 6838, 6839];
const PLACE_TEXT = 'Nesta tela não há o que gravar';
const QUICK_SAVED_TEXT = 'Gravação rápida feita';
const NOTE = 'Revisitar abre quando o capítulo for concluído';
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

const temps: string[] = [];
let browser: Browser | null = null;
let server: Server | null = null;
let base = '';

async function listen(s: Server): Promise<number> {
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      s.once('error', () => done(false));
      s.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) return port;
  }
  throw new Error('portas 6830–6839 ocupadas');
}

function plainSlide(id: string, objects: Slide['objects'] = []): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#203040' },
    objects,
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
  } as Slide;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const outs: Record<string, string> = {};
  const build = async (key: string, id: string, edit: (dir: string, p: Project) => void): Promise<void> => {
    const root = mkdtempSync(join(tmpdir(), `vnbobo-e2e-pe40-${key}-`));
    temps.push(root);
    const paths = vnboboPaths(root);
    const dir = join(paths.projects, id);
    cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    project.id = id;
    edit(dir, project);
    writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
    const r = await buildSite(id, {
      paths,
      playerDist: playerDir,
      engine: { version: '0.0.0' },
      now: () => new Date('2026-10-30T12:00:00.000Z'),
    }).catch((e: unknown) => {
      const issues = (e as { issues?: readonly string[] }).issues ?? [];
      throw new Error([e instanceof Error ? e.message : String(e), ...issues].join('\n'));
    });
    outs[key] = r.outDir;
  };
  const menu = (saveable: boolean | undefined) => (dir: string, p: Project) => {
    withMenuScreen(p);
    if (saveable !== undefined) (p.chapters[0] as { saveable?: boolean }).saveable = saveable;
    mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
    writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(menuSection()));
  };
  // PE40: o build de agora e o "de antes" (a tela de menu gravava) — o MESMO projeto (mesmo armazenamento)
  await build('agora', 'pe40-sintetico', menu(undefined));
  await build('antes', 'pe40-sintetico', menu(true));
  // PE41: título nativo, capítulos c1 e c2 (c1 tem um objeto que o conclui no perfil)
  await build('caps', 'pe41-sintetico', (dir, p) => {
    const fmt = (JSON.parse(readFileSync(join(dir, 'chapters', 'demo', 'main.json'), 'utf8')) as SectionFile).format;
    for (const id of ['c1', 'c2']) {
      p.chapters.push({
        id,
        title: id === 'c1' ? 'Primeiro' : 'Segundo',
        start: `${id}.s1`,
        kind: 'story',
        sections: [{ id: 'main', title: 'Principal', file: `chapters/${id}/main.json`, slides: [`${id}.s1`] }],
      } as Project['chapters'][number]);
      const objects =
        id === 'c1'
          ? ([
              {
                id: 'c1.s1/90',
                name: 'Concluir',
                kind: 'shape',
                x: 0,
                y: 0,
                w: 1,
                h: 1,
                geometry: { preset: 'rect' },
                fill: { type: 'none' },
                on: { click: [{ do: 'completeChapter', chapter: 'c1' }] },
              },
            ] as Slide['objects'])
          : [];
      mkdirSync(join(dir, 'chapters', id), { recursive: true });
      writeFileSync(
        join(dir, 'chapters', id, 'main.json'),
        JSON.stringify({ format: fmt, chapter: id, section: 'main', slides: [plainSlide(`${id}.s1`, objects)] }),
      );
    }
  });
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    const [, key = '', ...rest] = decodeURIComponent(u.pathname).split('/');
    const out = outs[key];
    let rel = rest.join('/');
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const abs = out ? normalize(join(out, rel)) : '';
    if (!out || !abs.startsWith(out + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', MIME[extname(abs)] ?? 'application/octet-stream');
    res.setHeader('cache-control', 'no-store');
    res.end(readFileSync(abs));
  });
  base = `http://127.0.0.1:${await listen(server)}/`;
}, 420_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}, 120_000);

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Os saves gravados no IndexedDB (loja `kv`): chave → slide. */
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

const clearToast = (page: Page): Promise<void> => page.evaluate(() => document.querySelector('.nvp-toast')?.remove());
const waitToast = (page: Page, text: string): Promise<unknown> =>
  page.waitForFunction((t) => document.querySelector('.nvp-toast')?.textContent === t, text, {
    timeout: 8000,
    polling: 30,
  });
const goto = (page: Page, id: string): Promise<void> =>
  page.evaluate((s) => window.__vnbobo?.game?.()?.goto(s), id).then(() => waitSlide(page, id));

/** Estado de um botão do player: existe, desligado, menor lado (px). */
const buttonInfo = (page: Page, action: string) =>
  page.evaluate((a) => {
    const b = document.querySelector<HTMLButtonElement>(`[data-nv-action="${a}"]`);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { disabled: b.disabled, text: b.textContent, min: Math.min(r.width, r.height) };
  }, action);

/** Abre o ≡ (quando os itens não estão à mostra) e lê o "Gravar rápido"; fecha de novo. */
async function quickSaveItem(page: Page): Promise<{ disabled: boolean; min: number } | null> {
  const opened = (await page.locator('[data-nv-action="quick-save"]').count()) === 0;
  if (opened) await page.click('[data-nv-action="quick-menu"]');
  await page.waitForSelector('[data-nv-action="quick-save"]', { timeout: 8000 });
  const info = await buttonInfo(page, 'quick-save');
  if (opened) await page.click('[data-nv-action="quick-menu"]');
  await pause(100);
  return info;
}

/** Pausa nativa (Esc) › Salvar: estado; fecha a pausa. */
async function pauseSave(page: Page): Promise<{ disabled: boolean; min: number } | null> {
  await page.evaluate(() => window.__vnbobo?.game?.()?.pause());
  await page.waitForSelector('.nvp-pause [data-nv-action="save"]', { timeout: 8000 });
  const info = await buttonInfo(page, 'save');
  await page.evaluate(() => window.__vnbobo?.game?.()?.resume());
  await page.waitForSelector('.nvp-pause', { state: 'detached', timeout: 8000 });
  return info;
}

async function start(ctx: BrowserContext, key: string): Promise<Page> {
  const page = await ctx.newPage();
  await page.goto(`${base}${key}/?seed=pe40`);
  await waitReady(page);
  await page.click('[data-nv-action="tap-to-play"]');
  return page;
}

const VIEWPORTS = [
  {
    name: '1280×720',
    make: (b: Browser) => b.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' }),
  },
  { name: '800×360', make: (b: Browser) => androidContext(b) },
] as const;

describe('PE40/PE41 no Edge — telas de menu não gravam; Revisitar só o concluído', () => {
  for (const vp of VIEWPORTS) {
    it(`PE40 ${vp.name}: F5/≡/pausa na tela de menu; história igual; quick antigo fora do F9 e do Continuar`, async (t) => {
      if (!browser || !base) return t.skip();
      const ctx = await vp.make(browser);
      const report: Record<string, unknown> = { viewport: vp.name };
      try {
        // ---- o build "de antes": um save de história e, DEPOIS, um quick na tela de menu ----
        const old = await start(ctx, 'antes');
        await waitSlide(old, TITLE);
        await goto(old, 'demo.s256');
        await old.evaluate(() => window.__vnbobo?.game?.()?.save('1'));
        await pause(50);
        await goto(old, MENU_SCREEN);
        await clearToast(old);
        await old.keyboard.press('F5');
        await waitToast(old, QUICK_SAVED_TEXT);
        const seeded = await saves(old);
        report['antes'] = seeded;
        expect(Object.values(seeded).sort()).toEqual(['demo.s256', MENU_SCREEN].sort());
        await old.close();

        // ---- o build de agora ----
        const page = await start(ctx, 'agora');
        await waitSlide(page, TITLE);
        // F9 no título: o quick antigo (na tela de menu) não abre
        await clearToast(page);
        await page.keyboard.press('F9');
        await waitToast(page, 'Nenhuma gravação rápida');
        await pause(300);
        expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(TITLE);
        // na tela de menu: F5 não grava
        await goto(page, MENU_SCREEN);
        const before = await saves(page);
        await clearToast(page);
        await page.keyboard.press('F5');
        await waitToast(page, PLACE_TEXT);
        await pause(200);
        expect(await saves(page)).toEqual(before);
        const qMenu = await quickSaveItem(page);
        const pMenu = await pauseSave(page);
        report['menu'] = { quickSave: qMenu, pauseSave: pMenu };
        expect(qMenu?.disabled).toBe(true);
        expect(pMenu?.disabled).toBe(true);
        expect(pMenu?.min).toBeGreaterThanOrEqual(44);
        expect(await saves(page)).toEqual(before);
        // na história: como antes
        await goto(page, 'demo.s256');
        const qStory = await quickSaveItem(page);
        const pStory = await pauseSave(page);
        report['story'] = { quickSave: qStory, pauseSave: pStory };
        expect(qStory?.disabled).toBe(false);
        expect(pStory?.disabled).toBe(false);
        await clearToast(page);
        await page.keyboard.press('F5');
        await waitToast(page, QUICK_SAVED_TEXT);
        const afterStory = await saves(page);
        expect(Object.values(afterStory).filter((s) => s === 'demo.s256').length).toBeGreaterThanOrEqual(2);
        report['saves'] = afterStory;
        await page.close();

        // ---- o Continuar do título com SÓ o quick antigo e o save de história mais velho (outro contexto) ----
        const ctx2 = await vp.make(browser);
        try {
          const old2 = await start(ctx2, 'antes');
          await waitSlide(old2, TITLE);
          await goto(old2, 'demo.s256');
          await old2.evaluate(() => window.__vnbobo?.game?.()?.save('1'));
          await pause(50);
          await goto(old2, MENU_SCREEN);
          await old2.keyboard.press('F5');
          await waitToast(old2, QUICK_SAVED_TEXT);
          await old2.close();
          const now = await start(ctx2, 'agora');
          await waitSlide(now, TITLE);
          await now.waitForFunction(
            (id) => window.__vnbobo?.game?.()?.view?.get(id)?.el.getAttribute('aria-disabled') !== 'true',
            TITLE_BUTTONS.cont,
            { timeout: 8000 },
          );
          const p = await now.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, TITLE_BUTTONS.cont);
          if (!p) throw new Error('Continuar sem ponto');
          if (vp.name === '800×360') await now.touchscreen.tap(p.x, p.y);
          else await now.mouse.click(p.x, p.y);
          await waitSlide(now, 'demo.s256');
          report['continue'] = await now.evaluate(() => window.__vnbobo?.slide());
          await now.close();
        } finally {
          await ctx2.close();
        }
      } finally {
        console.info(`[PE40] ${JSON.stringify(report)}`);
        await ctx.close();
      }
    }, 240_000);

    it(`PE41 ${vp.name}: Capítulos — c1 concluído Revisitar ligado, c2 em andamento desligado com nota`, async (t) => {
      if (!browser || !base) return t.skip();
      const ctx = await vp.make(browser);
      const report: Record<string, unknown> = { viewport: vp.name };
      try {
        const page = await start(ctx, 'caps');
        await waitScreen(page, 'title');
        // sem partida: "Começar" ligado
        await page.click('[data-nv-action="chapters"]');
        await waitScreen(page, 'chapters');
        await page.waitForSelector('[data-nv-action="chapter-start-c2"]');
        const fresh = {
          c1: await buttonInfo(page, 'chapter-start-c1'),
          c2: await buttonInfo(page, 'chapter-start-c2'),
        };
        report['semPartida'] = fresh;
        expect(fresh.c1).toMatchObject({ text: 'Começar', disabled: false });
        expect(fresh.c2).toMatchObject({ text: 'Começar', disabled: false });
        // a partida: c1 concluído (o objeto), campanha gravada em c2
        await page.click('[data-nv-action="back"]');
        await waitScreen(page, 'title');
        await page.click('[data-nv-action="new-game"]');
        await page.waitForFunction(() => window.__vnbobo?.slide() !== null, null, { timeout: 15_000 });
        await goto(page, 'c1.s1');
        // o clique entra quando o slide aceita entrada (repete até o perfil marcar o c1)
        await page.waitForFunction(
          () => {
            const g = window.__vnbobo?.game?.();
            if (g?.evaluate('completed("c1")') === true) return true;
            g?.input({ type: 'click', object: 'c1.s1/90', t: performance.now() });
            return false;
          },
          null,
          { timeout: 10_000, polling: 100 },
        );
        await goto(page, 'c2.s1');
        await page.evaluate(async () => {
          const g = window.__vnbobo?.game?.();
          await g?.save('1');
          await g?.halt('title');
        });
        await waitScreen(page, 'title');
        await page.click('[data-nv-action="chapters"]');
        await waitScreen(page, 'chapters');
        await page.waitForSelector('[data-nv-action="chapter-start-c2"]');
        const dom = await page.evaluate(() => {
          const info = (a: string) => {
            const b = document.querySelector<HTMLButtonElement>(`[data-nv-action="${a}"]`);
            if (!b) return null;
            const r = b.getBoundingClientRect();
            return { text: b.textContent, disabled: b.disabled, min: Math.min(r.width, r.height) };
          };
          const note = document.getElementById('chapter-note-c2');
          const nr = note?.getBoundingClientRect();
          return {
            c1: info('chapter-start-c1'),
            c2: info('chapter-start-c2'),
            continueC2: info('chapter-continue-c2'),
            note: note?.textContent ?? null,
            noteVisible: !!nr && nr.width > 0 && nr.height > 0,
            noteC1: document.getElementById('chapter-note-c1') !== null,
            describedBy: document
              .querySelector('[data-nv-action="chapter-start-c2"]')
              ?.getAttribute('aria-describedby'),
            minButton: Math.min(
              ...[...document.querySelectorAll<HTMLButtonElement>('.nvp-chapters button')].map((b) => {
                const r = b.getBoundingClientRect();
                return Math.min(r.width, r.height);
              }),
            ),
            hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          };
        });
        report['comPartida'] = dom;
        expect(dom.c1).toMatchObject({ text: 'Revisitar', disabled: false });
        expect(dom.c2).toMatchObject({ text: 'Revisitar', disabled: true });
        expect(dom.continueC2?.disabled).toBe(false);
        expect(dom.note).toBe(NOTE);
        expect(dom.noteVisible).toBe(true);
        expect(dom.noteC1).toBe(false);
        expect(dom.describedBy).toBe('chapter-note-c2');
        expect(dom.minButton).toBeGreaterThanOrEqual(44);
        // c1: a revisita começa
        await page.click('[data-nv-action="chapter-start-c1"]');
        await waitSlide(page, 'c1.s1');
        expect(await page.evaluate(() => window.__vnbobo?.game?.()?.replayState?.().active)).toBe(true);
        await page.close();
      } finally {
        console.info(`[PE41] ${JSON.stringify(report)}`);
        await ctx.close();
      }
    }, 180_000);
  }
});
