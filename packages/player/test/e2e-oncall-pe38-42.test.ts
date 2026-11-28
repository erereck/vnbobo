// @vitest-environment node
/**
 * Depois da F8 — plantão dos pedidos PE38–PE42: os pedidos JUNTOS no Microsoft Edge, num SITE DE VERDADE
 * (`buildSite` da CLI sobre uma cópia SINTÉTICA da fixture `minimal`), player de PRODUÇÃO, IndexedDB real. Servidor
 * na faixa do plantão (6890–6899). 1280×720 (mouse) e 800×360 (Android emulado, toque).
 *
 * O projeto: o título desenhado de `f8-title-fixture.ts` + três botões — "Opções" (`call` da TELA DE MENU `menu.s2`,
 * capítulo `launcher`), "Capítulos" (`menu: 'chapters'`) e "Começar" (`on.confirm: 'newGame'` e um `goto` de uma tela
 * de aviso `menu.s3` que termina em `newGame` — PE38); a tela de menu tem Voltar (`return`), Título (`goto` do
 * título), Gravar (`save` com slot) e Sair (`menu: 'title'`); capítulos de história `c1`/`c2` (o `c1` tem um objeto
 * que conclui o `c1`, outro que conclui o `c2` e um selo com `visibleWhen: 'replaying()'`).
 *
 * - PE42: 3 voltas título → Opções (pilha 1) → título por `goto`/`menu: 'title'`/`return`: pilha 0 em todas;
 * - PE40: na tela de menu, F5 e o botão Gravar não gravam (aviso; IndexedDB igual); a pausa: Salvar desligado com a
 *   nota ligada por `aria-describedby`;
 * - PE38: "Começar" pergunta antes (Não = fica no título; Sim = a tela de aviso);
 * - PE41: campanha com o `c1` concluído e quick em `c2`; Capítulos (aberto do título desenhado): Revisitar do `c1`
 *   ligado, do `c2` desligado com a nota; a revisita do `c1`: `replaying()` verdadeiro (o selo aparece), o jogo não
 *   grava, e concluir o `c2` lá dentro NÃO marca o perfil.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { TITLE, titleSection, withDesignedTitle } from './f8-title-fixture.ts';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  waitReady,
  waitScreen,
  waitSlide,
} from './support/edge.ts';

const PORTS = [6890, 6891, 6892, 6893, 6894, 6895, 6896, 6897, 6898, 6899];
const PLACE_TEXT = 'Nesta tela não há o que gravar';
const QUICK_SAVED_TEXT = 'Gravação rápida feita';
const NOTE = 'Revisitar abre quando o capítulo for concluído';
const MENU = 'menu.s2';
const NOTICE = 'menu.s3';
const B = {
  options: 'menu.s1/6',
  chapters: 'menu.s1/7',
  begin: 'menu.s1/8',
  back: 'menu.s2/1',
  title: 'menu.s2/2',
  save: 'menu.s2/3',
  quit: 'menu.s2/4',
  ok: 'menu.s3/1',
  done1: 'c1.s1/90',
  done2: 'c1.s1/91',
  badge: 'c1.s1/92',
} as const;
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
  throw new Error('portas 6890–6899 ocupadas');
}

function box(id: string, text: string, x: number, y: number, click: Action[], extra: Partial<SceneObject> = {}) {
  return {
    id,
    name: text,
    kind: 'shape',
    x,
    y,
    w: 280,
    h: 72,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#2E4A7A' },
    text: {
      insets: { l: 7, t: 3, r: 7, b: 3 },
      anchor: 'ctr',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ align: 'ctr', runs: [{ text, font: 'Arimo', size: 22, bold: true, color: '#FFFFFF' }] }],
    },
    on: { click },
    ui: true,
    ...extra,
  } as SceneObject;
}

function screen(id: string, objects: SceneObject[], extra: Partial<Slide> = {}): Slide {
  return {
    id,
    name: id,
    hidden: false,
    background: { type: 'solid', color: '#1E2A1A' },
    objects,
    choices: { items: objects.map((o) => o.id) },
    advance: { onClick: false },
    ...extra,
  } as Slide;
}

/** A seção `menu`: título desenhado (+ Opções, Capítulos, Começar), a tela de menu e a tela de aviso. */
function menuSection(): SectionFile {
  const s = titleSection();
  const title = s.slides[0];
  if (!title) throw new Error('sem título');
  title.objects.push(
    box(B.options, 'Opções', 650, 30, [{ do: 'call', slide: MENU } as Action]),
    box(B.chapters, 'Capítulos', 650, 130, [{ do: 'menu', menu: 'chapters' } as Action]),
    box(B.begin, 'Começar', 650, 230, [{ do: 'goto', slide: NOTICE } as Action]),
  );
  const begin = title.objects.find((o) => o.id === B.begin);
  if (begin?.on) (begin.on as { confirm?: string }).confirm = 'newGame';
  title.choices = { items: title.objects.map((o) => o.id) };
  s.slides.push(
    screen(MENU, [
      box(B.back, 'Voltar', 330, 30, [{ do: 'return' } as Action]),
      box(B.title, 'Título', 330, 130, [{ do: 'goto', slide: TITLE } as Action]),
      box(B.save, 'Gravar', 330, 230, [{ do: 'save', slot: '2' } as Action]),
      box(B.quit, 'Sair', 330, 330, [{ do: 'menu', menu: 'title' } as Action]),
    ]),
    screen(NOTICE, [box(B.ok, 'Entendi', 330, 230, [{ do: 'newGame' } as Action])]),
  );
  return s;
}

function storySlide(id: string, objects: SceneObject[]): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#203040' },
    objects,
    advance: { onClick: false },
  } as Slide;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-e2e-oncall-pe38-42-'));
  temps.push(root);
  const paths = vnboboPaths(root);
  const id = 'pe38-42-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  project.id = id;
  withDesignedTitle(project);
  const menu = project.chapters[0]?.sections[0];
  if (menu) menu.slides = [TITLE, MENU, NOTICE];
  mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
  writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(menuSection()));
  const fmt = (JSON.parse(readFileSync(join(dir, 'chapters', 'demo', 'main.json'), 'utf8')) as SectionFile).format;
  const tiny = (oid: string, chapter: string): SceneObject =>
    ({
      id: oid,
      name: oid,
      kind: 'shape',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      on: { click: [{ do: 'completeChapter', chapter }] },
    }) as SceneObject;
  for (const ch of ['c1', 'c2']) {
    project.chapters.push({
      id: ch,
      title: ch === 'c1' ? 'Primeiro' : 'Segundo',
      start: `${ch}.s1`,
      kind: 'story',
      sections: [{ id: 'main', title: 'Principal', file: `chapters/${ch}/main.json`, slides: [`${ch}.s1`] }],
    } as Project['chapters'][number]);
    const objects =
      ch === 'c1'
        ? [
            tiny(B.done1, 'c1'),
            tiny(B.done2, 'c2'),
            box(B.badge, 'Revisita', 100, 100, [], { visibleWhen: 'replaying()' }),
          ]
        : [];
    mkdirSync(join(dir, 'chapters', ch), { recursive: true });
    writeFileSync(
      join(dir, 'chapters', ch, 'main.json'),
      JSON.stringify({ format: fmt, chapter: ch, section: 'main', slides: [storySlide(`${ch}.s1`, objects)] }),
    );
  }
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
  const out = r.outDir;
  server = createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).slice(1);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const abs = normalize(join(out, rel));
    if (!abs.startsWith(out + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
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
const depth = (page: Page): Promise<number> =>
  page.evaluate(() => window.__vnbobo?.game?.()?.state.callStack.length ?? -1);
const evalExpr = (page: Page, expr: string): Promise<unknown> =>
  page.evaluate((e) => window.__vnbobo?.game?.()?.evaluate(e), expr);
/** O objeto está desenhado e visível na tela? */
const shown = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((oid) => {
    const el = window.__vnbobo?.game?.()?.view?.get(oid)?.el;
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  }, id);

/** Clica/toca no objeto pelo ponto do teste de toque (o input de verdade), repetindo até o slide mudar. */
async function press(page: Page, touch: boolean, id: string, to: string): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const p = await page.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, id);
    if (p) {
      if (touch) await page.touchscreen.tap(p.x, p.y);
      else await page.mouse.click(p.x, p.y);
      const ok = await waitSlide(page, to, 1500).then(
        () => true,
        () => false,
      );
      if (ok) return;
    } else await pause(150);
  }
  throw new Error(`${id} não levou a ${to}`);
}

/** Clique por evento do jogo (objetos sem área de toque útil), repetindo até a condição valer. */
async function inputUntil(page: Page, id: string, expr: string): Promise<void> {
  await page.waitForFunction(
    ([oid, e]) => {
      const g = window.__vnbobo?.game?.();
      if (g?.evaluate(e) === true) return true;
      g?.input({ type: 'click', object: oid, t: performance.now() });
      return false;
    },
    [id, expr] as const,
    { timeout: 10_000, polling: 150 },
  );
}

const VIEWPORTS = [
  {
    name: '1280×720',
    touch: false,
    make: (b: Browser) => b.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' }),
  },
  { name: '800×360', touch: true, make: (b: Browser) => androidContext(b) },
] as const;

describe('PE38–PE42 juntos no Edge (título desenhado, tela de menu chamada, revisita, Capítulos)', () => {
  for (const vp of VIEWPORTS) {
    it(`${vp.name}: PE42 pilha, PE40 tela de menu, PE38 pergunta, PE41 revisita`, async (t) => {
      if (!browser || !base) return t.skip();
      const ctx = await vp.make(browser);
      const report: Record<string, unknown> = { viewport: vp.name };
      const errors: string[] = [];
      try {
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`${base}?seed=pe38-42`);
        await waitReady(page);
        await page.click('[data-nv-action="tap-to-play"]');
        await waitSlide(page, TITLE);

        // ---- PE42: 3 voltas pela tela chamada, saindo por goto, menu:'title' e return ----
        const depths: number[][] = [];
        for (const exit of [B.title, B.quit, B.back]) {
          await press(page, vp.touch, B.options, MENU);
          const inMenu = await depth(page);
          await press(page, vp.touch, exit, TITLE);
          depths.push([inMenu, await depth(page)]);
        }
        report['pe42'] = depths;
        expect(depths).toEqual([
          [1, 0],
          [1, 0],
          [1, 0],
        ]);

        // ---- PE40: a tela de menu não grava ----
        await press(page, vp.touch, B.options, MENU);
        const before = await saves(page);
        await clearToast(page);
        await page.keyboard.press('F5');
        await waitToast(page, PLACE_TEXT);
        await clearToast(page);
        await page.evaluate((oid) => window.__vnbobo?.game?.()?.input({ type: 'click', object: oid, t: 0 }), B.save);
        await waitToast(page, PLACE_TEXT);
        await pause(200);
        const block = await page.evaluate(() => window.__vnbobo?.game?.()?.saveBlock?.() ?? null);
        await page.evaluate(() => window.__vnbobo?.game?.()?.pause());
        await page.waitForSelector('.nvp-pause [data-nv-action="save"]', { timeout: 8000 });
        const pauseSave = await page.evaluate(() => {
          const b = document.querySelector<HTMLButtonElement>('.nvp-pause [data-nv-action="save"]');
          const r = b?.getBoundingClientRect();
          return {
            disabled: b?.disabled,
            min: r ? Math.min(r.width, r.height) : 0,
            describedBy: b?.getAttribute('aria-describedby'),
            note: document.getElementById('pause-save-note')?.textContent,
          };
        });
        await page.evaluate(() => window.__vnbobo?.game?.()?.resume());
        await page.waitForSelector('.nvp-pause', { state: 'detached', timeout: 8000 });
        const after = await saves(page);
        report['pe40'] = { block, pauseSave, before: Object.keys(before).length, after: Object.keys(after).length };
        expect(block).toBe('place');
        expect(pauseSave).toEqual({
          disabled: true,
          min: pauseSave.min,
          describedBy: 'pause-save-note',
          note: `${PLACE_TEXT}.`,
        });
        expect(pauseSave.min).toBeGreaterThanOrEqual(44);
        expect(after).toEqual(before);
        await press(page, vp.touch, B.back, TITLE);

        // ---- PE38: "Começar" pergunta antes de ir à tela de aviso ----
        await pause(200);
        const begin = await page.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, B.begin);
        if (!begin) throw new Error('Começar sem ponto');
        if (vp.touch) await page.touchscreen.tap(begin.x, begin.y);
        else await page.mouse.click(begin.x, begin.y);
        await page.waitForSelector('[data-nv-action="confirm-cancel"]', { timeout: 8000 });
        await page.click('[data-nv-action="confirm-cancel"]');
        await page.waitForSelector('[data-nv-action="confirm-cancel"]', { state: 'detached', timeout: 8000 });
        await pause(300);
        const stayed = await page.evaluate(() => window.__vnbobo?.slide());
        if (vp.touch) await page.touchscreen.tap(begin.x, begin.y);
        else await page.mouse.click(begin.x, begin.y);
        await page.waitForSelector('[data-nv-action="confirm-ok"]', { timeout: 8000 });
        await page.click('[data-nv-action="confirm-ok"]');
        await waitSlide(page, NOTICE);
        report['pe38'] = { afterNo: stayed, afterYes: NOTICE };
        expect(stayed).toBe(TITLE);

        // ---- PE41: a campanha (c1 concluído; quick em c2) ----
        await page.evaluate((s) => window.__vnbobo?.game?.()?.goto(s), 'c1.s1');
        await waitSlide(page, 'c1.s1');
        const campaign = { replaying: await evalExpr(page, 'replaying()'), badge: await shown(page, B.badge) };
        await inputUntil(page, B.done1, 'completed("c1")');
        await page.evaluate((s) => window.__vnbobo?.game?.()?.goto(s), 'c2.s1');
        await waitSlide(page, 'c2.s1');
        await clearToast(page);
        await page.keyboard.press('F5');
        await waitToast(page, QUICK_SAVED_TEXT);
        await page.evaluate((s) => window.__vnbobo?.game?.()?.goto(s), TITLE);
        await waitSlide(page, TITLE);
        const titleDepth = await depth(page);
        // Capítulos aberto do título desenhado
        await page.evaluate(
          (oid) => window.__vnbobo?.game?.()?.input({ type: 'click', object: oid, t: 0 }),
          B.chapters,
        );
        await waitScreen(page, 'chapters');
        await page.waitForSelector('[data-nv-action="chapter-start-c2"]');
        const list = await page.evaluate(() => {
          const info = (a: string) => {
            const b = document.querySelector<HTMLButtonElement>(`[data-nv-action="${a}"]`);
            if (!b) return null;
            const r = b.getBoundingClientRect();
            return { text: b.textContent, disabled: b.disabled, min: Math.min(r.width, r.height) };
          };
          return {
            c1: info('chapter-start-c1'),
            c2: info('chapter-start-c2'),
            note: document.getElementById('chapter-note-c2')?.textContent ?? null,
            hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          };
        });
        expect(campaign).toEqual({ replaying: false, badge: false });
        expect(titleDepth).toBe(0);
        expect(list.c1).toMatchObject({ text: 'Revisitar', disabled: false });
        expect(list.c2).toMatchObject({ text: 'Revisitar', disabled: true });
        expect(list.note).toBe(NOTE);
        expect(list.c1?.min).toBeGreaterThanOrEqual(44);
        expect(list.hScroll).toBe(false);
        // a revisita do c1
        if (vp.touch) {
          const bb = await page.locator('[data-nv-action="chapter-start-c1"]').boundingBox();
          if (!bb) throw new Error('Revisitar sem caixa');
          await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
        } else await page.click('[data-nv-action="chapter-start-c1"]');
        await waitSlide(page, 'c1.s1');
        await page.waitForFunction((oid) => window.__vnbobo?.game?.()?.view?.get(oid) !== undefined, B.badge, {
          timeout: 8000,
        });
        await pause(300);
        const replay = {
          active: await page.evaluate(() => window.__vnbobo?.game?.()?.replayState?.().active),
          replaying: await evalExpr(page, 'replaying()'),
          badge: await shown(page, B.badge),
          block: await page.evaluate(() => window.__vnbobo?.game?.()?.saveBlock?.() ?? null),
        };
        // concluir o c2 DENTRO da revisita do c1: o perfil não ganha o c2
        const savesBefore = await saves(page);
        for (let i = 0; i < 3; i++) {
          await page.evaluate(
            (oid) => window.__vnbobo?.game?.()?.input({ type: 'click', object: oid, t: performance.now() }),
            B.done2,
          );
          await pause(150);
        }
        const profile = { c1: await evalExpr(page, 'completed("c1")'), c2: await evalExpr(page, 'completed("c2")') };
        report['pe41'] = { campaign, titleDepth, list, replay, profile };
        expect(replay).toEqual({ active: true, replaying: true, badge: true, block: 'replay' });
        expect(profile).toEqual({ c1: true, c2: false });
        expect(await saves(page)).toEqual(savesBefore);
        expect(errors).toEqual([]);
        await page.close();
      } finally {
        console.info(`[PE38-42] ${JSON.stringify(report)} erros=${errors.length}`);
        await ctx.close();
      }
    }, 300_000);
  }
});
