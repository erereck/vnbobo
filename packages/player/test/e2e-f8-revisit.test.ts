// @vitest-environment node
/**
 * F8.09 no Microsoft Edge (player de produção, `buildSite` da CLI, Android emulado 800×360 com toques) — capítulos sem
 * spoiler e revisita segura (F8_DESENHO §5.5). Projeto SINTÉTICO: a fixture `minimal` com mais 3 capítulos — dois
 * BLOQUEADOS (`unlockWhen` com uma flag que nunca liga; um com `lockedTitle`, outro sem) e um livre que termina no
 * 1º toque (`endShow`).
 *
 * 1. A lista nativa não tem o título de NENHUM capítulo bloqueado (busca no DOM inteiro — texto e atributos): mostra
 *    `lockedTitle` ou "Capítulo N"; botões ≥ 44 px.
 * 2. (com a ligação — `revisit.intercept(` no `game-runtime.ts` e `canReplay` no `app.ts`, pedidos ao plantão; pulado
 *    sem ela) com um save da campanha, Capítulos › Revisitar um capítulo até o fim volta ao título e o Continuar abre o
 *    save da campanha no mesmo slide, com as mesmas variáveis; Salvar desabilitado durante a revisita.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';

const WIRED =
  readFileSync(resolve(REPO_ROOT, 'packages/runtime/src/dom/game-runtime.ts'), 'utf8').includes('revisit.intercept(') &&
  readFileSync(resolve(REPO_ROOT, 'packages/player/src/app.ts'), 'utf8').includes('canReplay');
/** Faixa de portas da F8.09 (6030–6039). */
const PORTS = [6031, 6032, 6033];
/** Títulos dos capítulos bloqueados (inventados; nunca podem aparecer na lista). */
const SECRET_A = 'Segredo Zeta Qx';
const SECRET_B = 'Outro Segredo Wy';

const temps: string[] = [];
const temp = (p: string): string => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
let site: { url: string; server: Server } | null = null;
let browser: Browser | null = null;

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

function plainSlide(id: string, end: boolean): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#203040' },
    objects: [],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: end ? 'endShow' : 'next' }] },
  } as Slide;
}

function writeChapter(dir: string, format: SectionFile['format'], chapter: string, slides: Slide[]): void {
  const file = { format, chapter, section: 'main', slides } as SectionFile;
  mkdirSync(join(dir, 'chapters', chapter), { recursive: true });
  writeFileSync(join(dir, 'chapters', chapter, 'main.json'), JSON.stringify(file));
}

async function listen(server: Server): Promise<number> {
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      server.once('error', () => done(false));
      server.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) return port;
  }
  throw new Error('nenhuma porta livre na faixa da F8.09');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const root = temp('vnbobo-e2e-f809-');
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, 'revisita-f809');
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  project.id = 'revisita-f809';
  const fmt = (JSON.parse(readFileSync(join(dir, 'chapters', 'demo', 'main.json'), 'utf8')) as SectionFile).format;
  const chapter = (id: string, title: string, extra: Record<string, unknown>) => ({
    id,
    title,
    start: `${id}.s1`,
    kind: 'story' as const,
    sections: [{ id: 'main', title: 'Principal', file: `chapters/${id}/main.json`, slides: [`${id}.s1`] }],
    ...extra,
  });
  project.chapters.push(
    chapter('cap2', SECRET_A, { unlockWhen: 'flag("nunca_zq")', lockedTitle: 'Capítulo misterioso' }),
    chapter('cap3', SECRET_B, { unlockWhen: 'flag("nunca_zq")' }),
    chapter('cap4', 'Livre', {}),
  );
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
  for (const id of ['cap2', 'cap3', 'cap4']) writeChapter(dir, fmt, id, [plainSlide(`${id}.s1`, true)]);
  // PE41: o Revisitar só vale para capítulo CONCLUÍDO — um objeto no slide da campanha conclui o cap4 (teste 2)
  const demoFile = join(dir, 'chapters', 'demo', 'main.json');
  const demo = JSON.parse(readFileSync(demoFile, 'utf8')) as SectionFile;
  demo.slides
    .find((s) => s.id === 'demo.s256')
    ?.objects.push({
      id: 'demo.s256/90',
      name: 'Concluir',
      kind: 'shape',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      on: { click: [{ do: 'completeChapter', chapter: 'cap4' }] },
    } as Slide['objects'][number]);
  writeFileSync(demoFile, JSON.stringify(demo));
  const r = await buildSite('revisita-f809', {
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
  const port = await listen(server);
  site = { url: `http://127.0.0.1:${port}/`, server };
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((ok) => (site ? site.server.close(() => ok()) : ok()));
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}, 120_000);

const tap = (page: Page, id: string): Promise<void> => tapSelector(page, `[data-nv-action="${id}"]`);

async function toTitle(page: Page): Promise<void> {
  await page.goto(`${site?.url}?seed=f809`);
  await waitReady(page);
  await tap(page, 'tap-to-play');
  await waitScreen(page, 'title');
}

describe('F8.09 no Edge (Android 800×360) — capítulos sem spoiler e revisita', () => {
  it('a lista nativa não mostra o título de nenhum capítulo bloqueado; botões ≥ 44 px', async (t) => {
    if (!browser || !site) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await toTitle(page);
    await tap(page, 'chapters');
    await waitScreen(page, 'chapters');
    await page.waitForSelector('[data-nv-action="chapter-start-cap4"]');
    const dom = await page.evaluate(() => ({
      text: document.body.innerText,
      // o DOM do player inteiro (texto e atributos); o <head> fica de fora: a descrição do site é do build (pedido)
      html: document.body.outerHTML,
      head: document.head.innerHTML,
      titles: [...document.querySelectorAll('.nvp-chapter-title')].map((e) => e.textContent),
      sizes: [...document.querySelectorAll('.nvp-chapters button')].map((b) => {
        const r = b.getBoundingClientRect();
        return Math.min(r.width, r.height);
      }),
    }));
    expect(dom.html).not.toContain(SECRET_A);
    expect(dom.html).not.toContain(SECRET_B);
    // registro (pedido ao dono do build): a <meta name="description"> do site lista os títulos de TODOS os capítulos
    console.info(
      `[F8.09] títulos bloqueados no <head> do site: ${dom.head.includes(SECRET_A) || dom.head.includes(SECRET_B)}`,
    );
    expect(dom.titles).toEqual([
      expect.any(String),
      'Capítulo misterioso (bloqueado)',
      'Capítulo 3 (bloqueado)',
      'Livre',
    ]);
    expect(Math.min(...dom.sizes)).toBeGreaterThanOrEqual(44);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 120_000);

  it.skipIf(!WIRED)(
    'revisitar até o fim volta ao título e o Continuar abre a campanha igual',
    async (t) => {
      if (!browser || !site) return t.skip();
      const ctx = await androidContext(browser);
      const page = await ctx.newPage();
      const log = watchPage(page);
      await toTitle(page);
      await tap(page, 'new-game');
      await waitSlide(page, 'demo.s256');
      // PE41: o cap4 concluído no perfil (uma partida anterior) — o clique entra quando o slide aceita entrada
      await page.waitForFunction(
        () => {
          const g = window.__vnbobo?.game?.();
          if (g?.evaluate('completed("cap4")') === true) return true;
          g?.input({ type: 'click', object: 'demo.s256/90', t: performance.now() });
          return false;
        },
        null,
        { timeout: 10_000, polling: 100 },
      );
      const before = await page.evaluate(async () => {
        const g = window.__vnbobo?.game?.();
        const s = await g?.save('1');
        await g?.halt('title');
        return { slide: s?.slideId, vars: s?.vars };
      });
      await waitScreen(page, 'title');
      await tap(page, 'chapters');
      await page.waitForSelector('[data-nv-action="chapter-start-cap4"]');
      expect(await page.textContent('[data-nv-action="chapter-start-cap4"]')).toBe('Revisitar');
      await tap(page, 'chapter-start-cap4');
      await waitSlide(page, 'cap4.s1');
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.replayState?.().active)).toBe(true);
      // Salvar desabilitado com aviso durante a revisita
      await tap(page, 'pause');
      await page.waitForSelector('[data-nv-action="save"]');
      await tap(page, 'save');
      await page.waitForSelector('[data-nv-action="slot-1"]');
      expect(await page.textContent('body')).toContain('Revisita: o jogo não grava agora.');
      const disabled = await page.evaluate(() =>
        [...document.querySelectorAll('[data-nv-action^="slot-"]')].every((b) => (b as HTMLButtonElement).disabled),
      );
      expect(disabled).toBe(true);
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.__vnbobo?.game?.()?.resume());
      // o fim do capítulo revisitado (aberto do título) volta ao título
      await page.evaluate(() => window.__vnbobo?.game?.()?.request({ kind: 'endShow' } as never));
      await waitScreen(page, 'title');
      await tap(page, 'continue');
      await waitSlide(page, before.slide as string);
      const after = await page.evaluate(() => window.__vnbobo?.game?.()?.state.vars);
      expect(after).toEqual(before.vars);
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.replayState?.().active)).toBe(false);
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    },
    120_000,
  );
});
