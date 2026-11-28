// @vitest-environment node
/**
 * F8.15 — conteúdo sensível e avisos de conteúdo no MICROSOFT EDGE, build de PRODUÇÃO do player, Android emulado
 * (800×360, toque). Os dois ganchos da F8.15 ainda não estão ligados no `app.ts`/`game-runtime.ts` (do arquiteto de
 * plantão — pedidos 1 nos CONTRACT do player e do runtime): este teste os MONTA num build próprio, com um plugin do
 * Vite que aplica no código da build exatamente a ligação pedida (sem editar os arquivos; se o plantão já ligou, o
 * plugin não mexe). Um 2º build SEM o plugin é o "hoje" para a comparação de pixels.
 *
 * Projeto SINTÉTICO: cópia da fixture `minimal` + capítulo `cap1` (aviso de conteúdo) com 5 imagens sensíveis em 2
 * slides (3 com `alt`, 2 sem; uma dentro de grupo), uma imagem comum e a caixa de fala; capítulo `cap2` com outro aviso.
 * Imagens geradas aqui (ruído + degradê, `sharp`). Portas próprias (6040, 6041). Pulado sem o Edge.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import sharp from 'sharp';
import type { Plugin } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PLAYER_DIR,
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  waitReady,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const FIXTURE_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
const OUT = existsSync(join(REPO_ROOT, 'local'))
  ? join(REPO_ROOT, 'local', '.cache', 'f8c', 'e2e-f8-sensitive')
  : mkdtempSync(join(tmpdir(), 'vnbobo-e2e-f815-'));
const PORT_HOOKED = 6040;
const PORT_TODAY = 6041;

const OPTION_ID = 'opcao_suave';
const WARN1 = 'Este capítulo tem ventania e sustos.';
const WARN2 = 'Este capítulo tem uma discussão forte.';
/** Asset IDs sintéticos (16 hex). */
const A = (n: number): string => `f815${n.toString(16).padStart(12, '0')}`;
const SENSITIVE = [1, 2, 3, 4, 5].map(A);
const ALT_OF: Record<string, string> = { [A(1)]: A(11), [A(2)]: A(12), [A(4)]: A(14) };
const PLAIN = A(9);

let browser: Browser | null = null;
let hooked: Served | null = null;
let today: Served | null = null;
let projectDir = '';
let hookedDir = '';
const report: Record<string, unknown> = {};

// ---------------------------------------------------------------------------------------------------------------
// Build com os ganchos ligados (a ligação PEDIDA ao plantão, aplicada no código da build)
// ---------------------------------------------------------------------------------------------------------------

const RUNTIME_IMPORT = "import { sensitiveSlide } from '../core/sensitive.ts';";
const RUNTIME_CALL = 'return transformResolvedSlide(r, this.profileData.prefs, this.profileData);';
const APP_ANCHOR = 'this.game.on((e) => this.onGameEvent(e));';

function hookPlugin(applied: string[]): Plugin {
  const swap = (code: string, from: string, to: string, file: string): string => {
    if (!code.includes(from)) throw new Error(`F8.15 e2e: âncora sumiu em ${file}: ${from}`);
    applied.push(file);
    return code.replace(from, to);
  };
  return {
    name: 'f815-hooks',
    enforce: 'pre',
    transform(code, id) {
      const f = id.replace(/\\/g, '/');
      if (f.endsWith('runtime/src/dom/game-runtime.ts')) {
        if (code.includes('sensitiveContextOf(')) return null; // o plantão já ligou
        let c = swap(
          code,
          RUNTIME_IMPORT,
          "import { sensitiveSlide, sensitiveContextOf, describeSensitiveSwap } from '../core/sensitive.ts';",
          'game-runtime.ts',
        );
        c = swap(
          c,
          RUNTIME_CALL,
          'return sensitiveSlide(prefsSlide(r, this.profileData.prefs), this.profileData.prefs, this.profileData, ' +
            "sensitiveContextOf(this.project.player, (s) => this.log('info', describeSensitiveSwap(s))));",
          'game-runtime.ts',
        );
        return c;
      }
      if (f.endsWith('player/src/app.ts')) {
        const wired = code.includes('attachContentWarnings(');
        let c = code;
        if (!wired)
          c =
            "import { attachContentWarnings } from './warnings/warnings.ts';\n" +
            swap(
              c,
              APP_ANCHOR,
              `${APP_ANCHOR}
    {
      const w = attachContentWarnings({
        doc: this.doc,
        game: () => this.game,
        layer: this.ui.el,
        project: () => this.project,
        profile: () => this.profile,
        persistProfile: () => this.persistProfile(),
        note: (l, m) => this.note(l, m),
      });
      this.cleanups.push(() => w.dispose());
      this.game.on((e) => w.onGameEvent(e));
    }`,
              'app.ts',
            );
        // só para MEDIR (não faz parte do pedido): o perfil vivo e o registro do jogo na página
        return swap(
          c,
          APP_ANCHOR,
          `${APP_ANCHOR}
    {
      const probe = { profile: () => this.profile, paused: () => this.game?.paused ?? null, log: [] };
      window.__f815 = probe;
      this.game.on((e) => {
        if (e.type === 'log') probe.log.push(e.message);
      });
    }`,
          'app.ts (sonda)',
        );
      }
      return null;
    },
  };
}

async function buildHooked(): Promise<{ dir: string; applied: string[] }> {
  const out = mkdtempSync(join(tmpdir(), 'vnbobo-player-f815-'));
  const applied: string[] = [];
  const { build } = await import('vite');
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({
      root: PLAYER_DIR,
      configFile: join(PLAYER_DIR, 'vite.config.ts'),
      mode: 'production',
      logLevel: 'warn',
      plugins: [hookPlugin(applied)],
      build: { outDir: out, emptyOutDir: true, sourcemap: false },
    });
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
  return { dir: out, applied };
}

// ---------------------------------------------------------------------------------------------------------------
// Projeto sintético
// ---------------------------------------------------------------------------------------------------------------

/** PNG com ruído + degradê (decodificação de verdade, nunca cor única). */
async function noisyPng(seed: number, w: number, h: number): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  let s = seed * 9973 + 17;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const n = s % 40;
      const i = (y * w + x) * 3;
      raw[i] = (seed * 53 + (x * 255) / w + n) & 255;
      raw[i + 1] = (seed * 97 + (y * 255) / h + n) & 255;
      raw[i + 2] = (seed * 31 + n * 3) & 255;
    }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

function image(id: string, asset: string, x: number, y: number, alt?: string | null): SceneObject {
  return {
    id,
    name: `Figura ${id}`,
    kind: 'image',
    x,
    y,
    w: 200,
    h: 150,
    image: { asset },
    ...(alt === undefined ? {} : { sensitive: alt === null ? {} : { alt } }),
  } as SceneObject;
}

function speech(id: string, text: string): SceneObject {
  const box = JSON.parse(readFileSync(join(FIXTURE_DIR, 'chapters/demo/main.json'), 'utf8')).slides[1].objects[0];
  box.id = id;
  box.text.paragraphs = [{ runs: [{ text, font: 'Gelasio', size: 20, color: '#FFFFFF' }] }];
  return box as SceneObject;
}

function slide(id: string, objects: SceneObject[]): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#1D2B53' },
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    objects,
  } as Slide;
}

async function makeProject(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-f815-'));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const all = [...SENSITIVE, ...Object.values(ALT_OF), PLAIN];
  for (const [i, a] of all.entries()) {
    const png = await noisyPng(i + 1, 200, 150);
    writeFileSync(join(dir, 'assets', `${a}.png`), png);
    p.assets[a] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${a}.png`,
      bytes: png.length,
      w: 200,
      h: 150,
      hasAlpha: false,
      originalName: `${a}.png`,
      origin: [],
    };
  }
  const s1 = slide('cap1.s1', [
    image('cap1.s1/1', A(1), 20, 20, ALT_OF[A(1)]),
    image('cap1.s1/2', A(2), 250, 20, ALT_OF[A(2)]),
    image('cap1.s1/3', A(3), 480, 20, null),
    image('cap1.s1/4', PLAIN, 710, 20),
    speech('cap1.s1/9', 'ANA rega o girassol. CAIO acende o abajur.'),
  ]);
  const s2 = slide('cap1.s2', [
    {
      id: 'cap1.s2/7',
      name: 'Grupo',
      kind: 'group',
      x: 0,
      y: 0,
      w: 960,
      h: 300,
      children: [image('cap1.s2/4', A(4), 100, 60, ALT_OF[A(4)]), image('cap1.s2/5', A(5), 500, 60, null)],
    } as SceneObject,
    speech('cap1.s2/9', 'A luz pisca. Os dois respiram.'),
  ]);
  const s3 = slide('cap2.s1', [speech('cap2.s1/9', 'Mais tarde, a conversa fica difícil.')]);
  const sec = (chapter: string, slides: Slide[]): SectionFile =>
    ({
      ...JSON.parse(readFileSync(join(FIXTURE_DIR, 'chapters/demo/main.json'), 'utf8')),
      chapter,
      section: 'main',
      slides,
    }) as SectionFile;
  for (const [ch, slides] of [
    ['cap1', [s1, s2]],
    ['cap2', [s3]],
  ] as const) {
    mkdirSync(join(dir, 'chapters', ch), { recursive: true });
    writeFileSync(join(dir, 'chapters', ch, 'main.json'), JSON.stringify(sec(ch, [...slides])));
  }
  const demo = p.chapters[0]!;
  p.chapters.push(
    {
      ...demo,
      id: 'cap1',
      title: 'Capítulo 1',
      start: 'cap1.s1',
      contentWarning: WARN1,
      sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap1/main.json', slides: ['cap1.s1', 'cap1.s2'] }],
    },
    {
      ...demo,
      id: 'cap2',
      title: 'Capítulo 2',
      start: 'cap2.s1',
      contentWarning: WARN2,
      sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap2/main.json', slides: ['cap2.s1'] }],
    },
  );
  p.player = {
    ...p.player,
    options: [
      { id: OPTION_ID, label: 'Reduzir conteúdo sensível', group: 'Conteúdo', default: false, role: 'sensitive' },
    ],
  };
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  return dir;
}

// ---------------------------------------------------------------------------------------------------------------

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  mkdirSync(OUT, { recursive: true });
  const [b, todayDir] = await Promise.all([buildHooked(), buildPlayerOnce()]);
  hookedDir = b.dir;
  report['hooksApplied'] = b.applied;
  projectDir = await makeProject();
  hooked = await serveProject({ projectDir, playerDir: b.dir, port: PORT_HOOKED });
  today = await serveProject({ projectDir, playerDir: todayDir, port: PORT_TODAY });
}, 600_000);

afterAll(async () => {
  if (existsSync(OUT)) writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await hooked?.close();
  await today?.close();
  if (projectDir) rmSync(projectDir, { recursive: true, force: true });
  if (hookedDir) rmSync(hookedDir, { recursive: true, force: true });
}, 60_000);

async function open(ctx: BrowserContext, served: Served, slideId: string): Promise<Page> {
  const page = await ctx.newPage();
  const early = watchPage(page);
  await page.goto(`${served.url}?slide=${slideId}&seed=f815`);
  await waitReady(page);
  await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
  try {
    await waitSlide(page, slideId);
  } catch (e) {
    const errs = await page.evaluate(() => window.__vnbobo?.errors?.() ?? []);
    throw new Error(`${String(e)}\n${JSON.stringify({ errs, ...early })}`);
  }
  await page.waitForTimeout(150);
  return page;
}

const dialogInfo = (page: Page) =>
  page.evaluate(() => {
    const d = document.querySelector<HTMLElement>('[role="dialog"][data-nv-warning]');
    if (!d) return null;
    const btns = [...d.querySelectorAll<HTMLElement>('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { action: b.dataset['nvAction'], w: r.width, h: r.height };
    });
    return {
      chapter: d.dataset['nvWarning'],
      modal: d.getAttribute('aria-modal'),
      label: document.getElementById(d.getAttribute('aria-labelledby') ?? '')?.textContent ?? null,
      text: document.getElementById(d.getAttribute('aria-describedby') ?? '')?.textContent ?? null,
      focused: (document.activeElement as HTMLElement | null)?.dataset?.['nvAction'] ?? null,
      opaque: getComputedStyle(d).backgroundColor,
      btns,
    };
  });

type Probe = {
  profile: () => { flags: Record<string, unknown>; prefs: Record<string, unknown>; warningsSeen?: string[] };
  paused: () => boolean | null;
  log: string[];
};
const probe = <T>(page: Page, fn: (p: Probe) => T): Promise<T> => page.evaluate(fn as never) as Promise<T>;

/** O que está NA TELA no slide atual: imagens visíveis por asset, caixas dos objetos e o texto. */
const stageInfo = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.nv-slide');
    const imgs = [...(root?.querySelectorAll<HTMLImageElement>('img') ?? [])].map((im) => {
      const r = im.getBoundingClientRect();
      const visible =
        im.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true }) &&
        r.width > 0 &&
        r.height > 0;
      return { src: im.getAttribute('src') ?? '', visible };
    });
    const boxes: Record<string, number[]> = {};
    for (const el of root?.querySelectorAll<HTMLElement>('[data-nv-id]') ?? []) {
      const r = el.getBoundingClientRect();
      boxes[el.dataset['nvId'] ?? ''] = [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10);
    }
    return { imgs, boxes, text: root?.innerText ?? '' };
  });

async function pngDiff(a: Buffer, b: Buffer): Promise<number> {
  const [ra, rb] = await Promise.all([sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer()]);
  if (ra.length !== rb.length) return Number.POSITIVE_INFINITY;
  let n = 0;
  for (let i = 0; i < ra.length; i += 4) if (ra[i] !== rb[i] || ra[i + 1] !== rb[i + 1] || ra[i + 2] !== rb[i + 2]) n++;
  return n;
}

describe('F8.15 no player (Edge, build de produção, Android 800×360)', () => {
  it('aviso 1× por capítulo (role="dialog", foco, ≥ 44 px), desligada = pixel de hoje, ligada = 0 sensível visível', async (t) => {
    if (!browser || !hooked || !today) return t.skip();
    expect(report['hooksApplied']).toBeDefined();
    const ctx = await androidContext(browser);
    const page = await open(ctx, hooked, 'cap1.s1');
    const log = watchPage(page);

    // --- aviso de conteúdo na 1ª entrada do capítulo
    const d = await dialogInfo(page);
    report['dialog'] = d;
    expect(d).not.toBeNull();
    expect(d!.chapter).toBe('cap1');
    expect(d!.modal).toBe('true');
    expect(d!.label).toBe('Aviso de conteúdo');
    expect(d!.text).toBe(WARN1);
    expect(d!.focused).toBe('warning-continue');
    expect(d!.opaque, 'fundo opaco: a cena não aparece por trás').toMatch(/^rgb\(/);
    for (const b of d!.btns) expect(Math.min(b.w, b.h), b.action).toBeGreaterThanOrEqual(44);
    // a caixa SEGURA o jogo (timeline, avanço, Auto e áudio congelados pela pausa do runtime)
    expect(await probe(page, () => window.__f815.paused())).toBe(true);
    await page.screenshot({ path: join(OUT, '01-aviso.png') });
    // o toque no fundo da caixa não avança o jogo
    await page.touchscreen.tap(20, 340);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('cap1.s1');
    // Continuar (toque de verdade)
    const box = await page.locator('[data-nv-action="warning-continue"]').boundingBox();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.waitForTimeout(150);
    expect(await dialogInfo(page)).toBeNull();
    expect(await probe(page, () => window.__f815.paused())).toBe(false);
    expect(await page.locator('.nvp-screen').count()).toBe(0);
    expect(await probe(page, () => window.__f815.profile().warningsSeen)).toEqual(['cap1']);
    // o 2º slide do capítulo: sem aviso
    await page.evaluate(() => window.__vnbobo?.goto('cap1.s2'));
    await waitSlide(page, 'cap1.s2');
    expect(await dialogInfo(page)).toBeNull();

    // --- desligada = igual a hoje (pixel), nos 2 slides
    const shotsOff: Buffer[] = [];
    const infoOff = [];
    for (const s of ['cap1.s1', 'cap1.s2']) {
      await page.evaluate((id) => window.__vnbobo?.goto(id), s);
      await waitSlide(page, s);
      await page.waitForTimeout(400);
      shotsOff.push(await page.screenshot());
      infoOff.push(await stageInfo(page));
    }
    const ctxToday = await androidContext(browser);
    const diffs: number[] = [];
    for (const [i, s] of ['cap1.s1', 'cap1.s2'].entries()) {
      const p0 = await open(ctxToday, today, s);
      // plantão (fechamento da 2b): o player normal também liga os avisos — a caixa da 1ª entrada sai antes da foto
      const cont = p0.locator('[data-nv-action="warning-continue"]');
      if (await cont.count()) await cont.click();
      await p0.waitForTimeout(250);
      const shot = await p0.screenshot();
      writeFileSync(join(OUT, `02-hoje-${s}.png`), shot);
      writeFileSync(join(OUT, `02-desligada-${s}.png`), shotsOff[i]!);
      diffs.push(await pngDiff(shot, shotsOff[i]!));
      await p0.close();
    }
    await ctxToday.close();
    report['pixelDiffOffVsToday'] = diffs;
    expect(diffs).toEqual([0, 0]);
    const offVisible = infoOff
      .flatMap((x) => x.imgs)
      .filter((i) => i.visible && SENSITIVE.some((a) => i.src.includes(a)));
    expect(offVisible).toHaveLength(5);

    // --- ligada: 0 sensível visível; alt na mesma caixa; texto igual; 5 trocas no registro do jogo
    await page.evaluate((id) => {
      window.__f815.profile().flags[id] = true;
    }, OPTION_ID);
    const before = (await probe(page, () => window.__f815.log.length)) as number;
    const infoOn = [];
    for (const [i, s] of ['cap1.s1', 'cap1.s2'].entries()) {
      await page.evaluate((id) => window.__vnbobo?.goto(id), s);
      await waitSlide(page, s);
      await page.waitForTimeout(400);
      const info = await stageInfo(page);
      infoOn.push(info);
      await page.screenshot({ path: join(OUT, `03-ligada-${s}.png`) });
      expect(info.text, s).toBe(infoOff[i]!.text);
      for (const [id, b] of Object.entries(infoOff[i]!.boxes)) expect(info.boxes[id], `${s} ${id}`).toEqual(b);
    }
    const on = infoOn.flatMap((x) => x.imgs);
    const sensitiveVisible = on.filter((i) => i.visible && SENSITIVE.some((a) => i.src.includes(a)));
    const altVisible = on.filter((i) => i.visible && Object.values(ALT_OF).some((a) => i.src.includes(a)));
    report['on'] = { sensitiveVisible: sensitiveVisible.length, altVisible: altVisible.length, imgs: on };
    expect(sensitiveVisible).toHaveLength(0);
    expect(altVisible).toHaveLength(3);
    expect(on.filter((i) => i.visible && i.src.includes(PLAIN))).toHaveLength(1);
    const swaps = ((await probe(page, () => window.__f815.log)) as string[])
      .slice(before)
      .filter((m) => m.startsWith('conteúdo sensível'));
    const objects = new Set(swaps.map((m) => m.split(' ')[2]));
    report['swapLog'] = { messages: swaps.length, objects: [...objects] };
    expect(objects.size).toBe(5);

    // --- revisita depois de visto (recarregar a página: o perfil vem do IndexedDB) = sem aviso
    const again = await open(ctx, hooked, 'cap1.s1');
    expect(await dialogInfo(again)).toBeNull();
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
    await ctx.close();
  }, 240_000);

  it('teclado: Tab fica na caixa, Esc = Continuar sem avançar o jogo; "Não mostrar avisos" desliga os próximos', async (t) => {
    if (!browser || !hooked) return t.skip();
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      locale: 'pt-BR',
      serviceWorkers: 'block',
    });
    const page = await open(ctx, hooked, 'cap1.s1');
    expect((await dialogInfo(page))?.focused).toBe('warning-continue');
    await page.keyboard.press('Tab');
    expect((await dialogInfo(page))?.focused).toBe('warning-disable');
    await page.keyboard.press('Tab');
    expect((await dialogInfo(page))?.focused).toBe('warning-continue');
    await page.keyboard.press('Space'); // o espaço do botão: Continuar (não avança o jogo)
    await page.waitForTimeout(200);
    expect(await dialogInfo(page)).toBeNull();
    expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('cap1.s1');

    // cap2: Esc fecha como Continuar
    await page.evaluate(() => window.__vnbobo?.goto('cap2.s1'));
    await waitSlide(page, 'cap2.s1');
    await page.waitForTimeout(150);
    expect((await dialogInfo(page))?.text).toBe(WARN2);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect(await dialogInfo(page)).toBeNull();
    expect(await page.evaluate(() => document.querySelector('.nvp-root.nvp-paused') !== null)).toBe(false);
    expect(await probe(page, () => window.__f815.profile().warningsSeen)).toEqual(['cap1', 'cap2']);
    await ctx.close();

    // outro perfil: "Não mostrar avisos" no cap1 → o cap2 não avisa
    const ctx2 = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      locale: 'pt-BR',
      serviceWorkers: 'block',
    });
    const p2 = await open(ctx2, hooked, 'cap1.s1');
    await p2.keyboard.press('Tab');
    await p2.keyboard.press('Enter');
    await p2.waitForTimeout(200);
    expect(await dialogInfo(p2)).toBeNull();
    expect(await probe(p2, () => window.__f815.profile().prefs['contentWarnings'])).toBe(false);
    await p2.evaluate(() => window.__vnbobo?.goto('cap2.s1'));
    await waitSlide(p2, 'cap2.s1');
    await p2.waitForTimeout(200);
    expect(await dialogInfo(p2)).toBeNull();
    report['keyboard'] = 'Tab/Shift preso na caixa; Espaço/Esc = Continuar; Enter no "Não mostrar avisos" desliga';
    await ctx2.close();
  }, 120_000);
});

declare global {
  interface Window {
    __f815: Probe;
  }
}
