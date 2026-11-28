// @vitest-environment node
/**
 * F8.07 no Microsoft Edge (build de PRODUÇÃO do player; 800×360, a tela deitada do Android; perfil PERSISTENTE do
 * navegador nas portas 6010–6011): leitura, intensidade, teclado e acessibilidade (F8_DESENHO §5.4). Jogos
 * SINTÉTICOS: a fixture `vn` do formato + o capítulo `leit` (falas inventadas, cores de exemplo).
 *
 * 1. Configurações só pelo teclado: Tab alcança todo controle novo com o foco VISÍVEL; a opacidade para no mínimo do
 *    projeto; alto contraste, reduzir movimento e tremores gravam; Voltar devolve o foco; RECARREGAR mantém tudo.
 * 2. Alto contraste MEDIDO: a fala sobre a caixa ≥ 7:1 com o slide de fundo BRANCO (cores pintadas no DOM).
 * 3. `autoFitSpeech`: uma fala 50 % mais longa que a caixa não transborda em 1,0 nem em 1,5 (medido no DOM); o mesmo
 *    jogo sem o campo transborda (controle).
 * 4. Ritmo do Auto: segura `autoHoldMs` (± 50 ms, contra a fala igual sem segurar) e PARA no `autoStop`; o Pular passa
 *    pelo que segura e para no `autoStop`. O ▶ discreto aparece depois de `idleHintMs` num passo sem caixa.
 * 5. Tela cheia: a opção liga na hora; fechar e reabrir o navegador → volta no 1º clique.
 * 6. Apresentação comum (`kiosk: false`): espaço/→/PageDown = clique (o grupo "Ao Clicar" antes do próximo slide),
 *    ←/PageUp voltam, Enter e F5 não avançam.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  contrastRatio,
  formatColor,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { REPO_ROOT, buildPlayerOnce, waitReady, waitSlide, watchPage } from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const VN_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/vn');
/** A faixa de portas desta tarefa (F8.07): 6010–6019 — a 1ª livre para cada servidor. */
const PORT_RANGE = [6010, 6019] as const;
async function freePort(skip: readonly number[] = []): Promise<number> {
  const { createServer } = await import('node:net');
  for (let p = PORT_RANGE[0]; p <= PORT_RANGE[1]; p++) {
    if (skip.includes(p)) continue;
    const ok = await new Promise<boolean>((done) => {
      const srv = createServer();
      srv.once('error', () => done(false));
      srv.listen(p, '127.0.0.1', () => srv.close(() => done(true)));
    });
    if (ok) return p;
  }
  throw new Error('nenhuma porta livre em 6010–6019');
}
const temps: string[] = [];
const temp = (p: string): string => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};

/** Fala ~2× mais longa que a caixa da fixture (760×100 pt, 24 pt): frases genéricas inventadas. */
const LONG =
  'A tarde seguia mansa e o vento levava folhas secas pela calçada inteira. ' +
  'Lá no fundo da rua, alguém cantarolava uma música antiga, sem pressa nenhuma. ' +
  'As janelas abertas deixavam entrar um cheiro de bolo recém-saído do forno. ' +
  'Ninguém parecia lembrar do relógio, e tudo bem: o dia ainda tinha muito para contar. ' +
  'Mais adiante, um portão rangia baixinho cada vez que a brisa voltava.';
const SAME = 'Esta fala tem o mesmo tamanho nos dois slides.';

const line = (text: string): NonNullable<Slide['line']> => ({ speaker: 'ana', runs: [{ text }] });
const speech = (id: string, text: string, extra: Partial<Slide> = {}): Slide => ({
  id,
  hidden: false,
  kind: 'dialogue',
  layout: 'fala',
  background: { type: 'solid', color: '#FFFFFF' },
  objects: [],
  advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
  line: line(text),
  ...extra,
});
const rect = (id: string, extra: Record<string, unknown> = {}): SceneObject =>
  ({
    id,
    name: id,
    kind: 'shape',
    x: 380,
    y: 200,
    w: 200,
    h: 100,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#2F6FDB' },
    ...extra,
  }) as SceneObject;

/** O capítulo `leit` (VN): contraste, fala longa, ritmo do Auto, passo sem caixa. */
function readingSlides(): Slide[] {
  return [
    speech('leit.s1', 'Olá! Esta é uma fala curta.'),
    speech('leit.s2', LONG),
    speech('leit.s3', SAME, { autoHoldMs: 1500 }),
    speech('leit.s4', SAME),
    speech('leit.s5', 'Um momento de peso: o Auto para aqui.', { autoStop: true }),
    {
      id: 'leit.s6',
      hidden: false,
      kind: 'cutscene',
      background: { type: 'solid', color: '#335577' },
      objects: [rect('leit.s6/1')],
      advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    },
  ];
}

/** Apresentação comum: 4 slides que avançam pelo clique; o 2º tem um grupo "Ao Clicar". */
function presentationSlides(): Slide[] {
  const pres = (id: string, extra: Partial<Slide> = {}): Slide => ({
    id,
    hidden: false,
    background: { type: 'solid', color: '#FFFFFF' },
    objects: [rect(`${id}/1`)],
    advance: { onClick: true },
    ...extra,
  });
  return [
    pres('pres.s1'),
    pres('pres.s2', {
      objects: [rect('pres.s2/1'), rect('pres.s2/2', { y: 320, hidden: true })],
      timeline: {
        main: [
          {
            trigger: 'click',
            effects: [
              {
                target: { object: 'pres.s2/2' },
                class: 'entr',
                start: 'click',
                delay: 0,
                behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
              },
            ],
          },
        ],
      },
    }),
    pres('pres.s3'),
    pres('pres.s4'),
  ];
}

/** Grava o projeto: a fixture `vn` + um capítulo com `slides`. */
function writeProject(prefix: string, chapter: string, slides: Slide[], player: Partial<Project['player']>): string {
  const d = temp(prefix);
  cpSync(VN_DIR, d, { recursive: true });
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as Project;
  project.id = `${chapter}-f807`;
  project.chapters.push({
    id: chapter,
    title: 'Teste',
    start: slides[0]?.id as string,
    kind: 'story',
    sections: [
      { id: 'main', title: 'Principal', file: `chapters/${chapter}/main.json`, slides: slides.map((s) => s.id) },
    ],
  } as Project['chapters'][number]);
  Object.assign(project.player, player);
  mkdirSync(join(d, 'chapters', chapter), { recursive: true });
  const sec: SectionFile = { format: 'novelo/1', chapter, section: 'main', slides } as SectionFile;
  writeFileSync(join(d, 'chapters', chapter, 'main.json'), JSON.stringify(sec));
  writeFileSync(join(d, 'project.json'), JSON.stringify(project));
  return d;
}

let edgeOk = true;
let main: Served | null = null;
let plain: Served | null = null;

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
  main = await serveProject({
    projectDir: writeProject('vnbobo-f807-a-', 'leit', readingSlides(), {
      autoFitSpeech: true,
      idleHintMs: 800,
      minBoxOpacity: 0.6,
    }),
    playerDir,
    port: await freePort(),
  });
  plain = await serveProject({
    projectDir: writeProject('vnbobo-f807-b-', 'pres', [...presentationSlides(), speech('pres.s9', LONG)], {
      kiosk: false,
    }),
    playerDir,
    port: await freePort([Number(new URL(main.url).port)]),
  });
}, 300_000);

afterAll(async () => {
  await main?.close();
  await plain?.close();
  for (const d of temps.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // perfil do Edge ainda preso (um teste que falhou no meio): a pasta temporária fica
    }
  }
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

async function play(page: Page, served: Served, slide: string): Promise<void> {
  await page.goto(`${served.url}?seed=f807&slide=${slide}`);
  await waitReady(page);
  await page.click('[data-nv-action="tap-to-play"]');
  await waitSlide(page, slide);
}

const focused = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.activeElement?.getAttribute('data-nv-action') ?? null);

/** Abre as Configurações pela pausa nativa (Esc), só com o teclado. */
async function openSettings(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-nv-action="settings"]');
  await page.focus('[data-nv-action="settings"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.nvp-settings-screen');
}

/** Fecha as Configurações e a pausa (Esc, Esc), esperando cada uma sumir. */
async function closeSettings(page: Page): Promise<void> {
  // Esc até as Configurações e a pausa saírem (cada Esc fecha a tela de cima; espera o estado assentar)
  for (let i = 0; i < 4; i++) {
    const open = await page.evaluate(
      () => document.querySelector('.nvp-settings-screen') !== null || window.__vnbobo?.game?.()?.paused === true,
    );
    if (!open) break;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await page.waitForFunction(
    () => document.querySelector('.nvp-settings-screen') === null && window.__vnbobo?.game?.()?.paused === false,
    undefined,
    { timeout: 5000 },
  );
}

/** Altura do conteúdo da fala ÷ altura útil da caixa de texto (> 1 = transborda). */
async function speechOverflow(page: Page, id: string): Promise<number> {
  return page.evaluate((oid) => {
    const g = window.__vnbobo?.game?.() as unknown as { view: { get(i: string): { el: HTMLElement } | undefined } };
    const el = g.view.get(oid)?.el;
    const box = el?.querySelector('.nv-text') as HTMLElement;
    const cs = getComputedStyle(box);
    const r = box.getBoundingClientRect();
    const inner = r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const ps = [...box.querySelectorAll('.nv-p')].map((p) => p.getBoundingClientRect());
    const content = Math.max(...ps.map((p) => p.bottom)) - Math.min(...ps.map((p) => p.top));
    return content / inner;
  }, id);
}

/** `rgb(…)`/`rgba(…)` → `#RRGGBB[AA]`. */
function hex(css: string, opacity = 1): string {
  const m = /rgba?\(([^)]+)\)/.exec(css);
  const [r, g, b, a] = (m?.[1] ?? '0,0,0').split(',').map((x) => parseFloat(x));
  return formatColor({ r: r ?? 0, g: g ?? 0, b: b ?? 0, a: (a ?? 1) * opacity });
}

describe('F8.07 no Edge — leitura, intensidade, teclado e acessibilidade', () => {
  it('Configurações só pelo teclado (foco visível), gravadas na hora e depois de recarregar; contraste ≥ 7:1 medido', async (t) => {
    if (!edgeOk || !main) return t.skip();
    const { ctx, page } = await open(temp('vnbobo-f807-perfil-'));
    const log = watchPage(page);
    await play(page, main, 'leit.s1');
    await openSettings(page);
    // foco inicial dentro da tela; Tab percorre todos os controles com o foco VISÍVEL
    const seen: { id: string | null; ring: boolean }[] = [];
    for (let i = 0; i < 40; i++) {
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const cs = el ? getComputedStyle(el) : null;
        const ring =
          !!cs && ((cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none');
        return { id: el?.getAttribute('data-nv-action') ?? null, ring, inside: !!el?.closest('.nvp-settings-screen') };
      });
      expect(info.inside).toBe(true);
      seen.push({ id: info.id, ring: info.ring });
      if (info.id === 'back') break;
      await page.keyboard.press('Tab');
    }
    const ids = seen.map((s) => s.id);
    for (const id of ['box-opacity', 'high-contrast', 'reduce-motion', 'reduce-shake', 'text-scale', 'fullscreen-pref'])
      expect(ids).toContain(id);
    expect(seen.filter((s) => s.id && !s.ring).map((s) => s.id)).toEqual([]);
    // a opacidade pelo teclado: para no mínimo do projeto (60 %)
    await page.focus('[data-nv-action="box-opacity"]');
    for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowLeft');
    expect(await page.inputValue('[data-nv-action="box-opacity"]')).toBe('60');
    for (const id of ['high-contrast', 'reduce-motion', 'reduce-shake']) {
      await page.focus(`[data-nv-action="${id}"]`);
      await page.keyboard.press('Space');
    }
    // Voltar: o foco volta ao controle de origem
    await page.focus('[data-nv-action="back"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.nvp-settings-screen', { state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-nv-action') === 'settings', undefined, {
      timeout: 3000,
    });
    expect(await focused(page)).toBe('settings');
    expect(await page.evaluate(() => document.querySelector('#app')?.getAttribute('data-nv-motion'))).toBe('reduced');
    // RECARREGAR: tudo continua
    await page.waitForTimeout(400);
    await play(page, main, 'leit.s1');
    await openSettings(page);
    const state = await page.evaluate(() => {
      const q = (id: string): HTMLInputElement =>
        document.querySelector(`[data-nv-action="${id}"]`) as HTMLInputElement;
      return {
        box: q('box-opacity').value,
        hc: q('high-contrast').checked,
        rm: q('reduce-motion').checked,
        rs: q('reduce-shake').checked,
        motion: document.querySelector('#app')?.getAttribute('data-nv-motion'),
      };
    });
    expect(state).toEqual({ box: '60', hc: true, rm: true, rs: true, motion: 'reduced' });
    await closeSettings(page);
    // contraste MEDIDO no slide de fundo branco (a caixa opaca e o texto pintados no DOM)
    await page.evaluate(() => window.__vnbobo?.goto('leit.s1'));
    await waitSlide(page, 'leit.s1');
    const colors = await page.evaluate(() => {
      const g = window.__vnbobo?.game?.() as unknown as { view: { get(i: string): { el: HTMLElement } | undefined } };
      const boxEl = g.view.get('layout:fala/1')?.el as HTMLElement;
      const shape = boxEl.querySelector('path, rect') as SVGElement;
      const cs = getComputedStyle(shape);
      const runs = [...(g.view.get('layout:fala/2')?.el.querySelectorAll('.nv-p span') ?? [])] as HTMLElement[];
      return {
        fill: cs.fill,
        fillOpacity: parseFloat(cs.fillOpacity || '1'),
        text: [...new Set(runs.map((s) => getComputedStyle(s).color))],
        bg: getComputedStyle(g.view.get('layout:fala/1')?.el.closest('.nv-slide') as HTMLElement).backgroundColor,
      };
    });
    expect(hex(colors.bg)).toBe('#FFFFFF');
    const fill = hex(colors.fill, colors.fillOpacity);
    const ratios = colors.text.map((c) => contrastRatio(hex(c), fill, '#FFFFFF'));
    expect(ratios.length).toBeGreaterThan(0);
    for (const r of ratios) expect(r).toBeGreaterThanOrEqual(7);
    console.log(
      `[F8.07] alto contraste: caixa ${fill}, texto ${colors.text.join(' ')} → ${ratios.map((r) => r.toFixed(1)).join(', ')}:1`,
    );
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 180_000);

  it('autoFitSpeech: a fala 50 % mais longa não transborda em 1,0 nem em 1,5; sem o campo, transborda', async (t) => {
    if (!edgeOk || !main || !plain) return t.skip();
    const { ctx, page } = await open(temp('vnbobo-f807-fit-'));
    await play(page, plain, 'pres.s9');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const control = await speechOverflow(page, 'layout:fala/2');
    expect(control).toBeGreaterThanOrEqual(1.5);
    await play(page, main, 'leit.s2');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const at1 = await speechOverflow(page, 'layout:fala/2');
    expect(at1).toBeLessThanOrEqual(1.01);
    // tamanho 1,5 pelas Configurações (o 3º nível)
    await openSettings(page);
    await page.selectOption('[data-nv-action="text-size"]', '2');
    await closeSettings(page);
    await page.evaluate(() => window.__vnbobo?.goto('leit.s1'));
    await waitSlide(page, 'leit.s1');
    await page.evaluate(() => window.__vnbobo?.goto('leit.s2'));
    await waitSlide(page, 'leit.s2');
    await page.waitForTimeout(300);
    const at15 = await speechOverflow(page, 'layout:fala/2');
    expect(at15).toBeLessThanOrEqual(1.01);
    console.log(
      `[F8.07] autoFitSpeech: sem o campo ${control.toFixed(2)}× a caixa; com ele ${at1.toFixed(2)}× (1,0) e ${at15.toFixed(2)}× (1,5)`,
    );
    await ctx.close();
  }, 180_000);

  it('Auto segura `autoHoldMs` (± 50 ms) e para no `autoStop`; o Pular passa e para; ▶ discreto depois de `idleHintMs`', async (t) => {
    if (!edgeOk || !main) return t.skip();
    const { ctx, page } = await open(temp('vnbobo-f807-auto-'));
    await play(page, main, 'leit.s3');
    await page.click('[data-nv-action="quick-menu"]');
    await page.click('[data-nv-action="quick-auto"]');
    await waitSlide(page, 'leit.s5', 30_000);
    await page.waitForTimeout(3500);
    const st = await page.evaluate(() => window.__vnbobo?.vn?.());
    expect(st?.auto).toBe(true);
    expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('leit.s5');
    expect(st?.lastStop).toEqual({ slide: 'leit.s5', reason: 'momento de peso' });
    const s3 = st?.autoLog.find((a) => a.slide === 'leit.s3');
    const s4 = st?.autoLog.find((a) => a.slide === 'leit.s4');
    expect(s3?.holdMs).toBe(1500);
    const held = (s3?.elapsedMs ?? 0) - (s4?.elapsedMs ?? 0);
    expect(Math.abs(held - 1500)).toBeLessThanOrEqual(50);
    // o toque segue: s5 → s6 (passo sem caixa) e o ▶ discreto depois de 800 ms
    await page.click('[data-nv-action="quick-menu"]');
    await page.click('[data-nv-action="quick-auto"]');
    await page.mouse.click(400, 120);
    await waitSlide(page, 'leit.s6');
    const t0 = Date.now();
    await page.waitForSelector('.nvp-idle-hint', { timeout: 5000 });
    const idle = Date.now() - t0;
    expect(idle).toBeGreaterThanOrEqual(700);
    // Pular (pular tudo): passa pelo slide que SEGURA e para no "momento de peso"
    await page.evaluate(() => window.__vnbobo?.goto('leit.s3'));
    await waitSlide(page, 'leit.s3');
    await openSettings(page);
    await page.click('[data-nv-action="skip-unread"]');
    await closeSettings(page);
    await page.click('[data-nv-action="quick-menu"]');
    const t1 = Date.now();
    await page.click('[data-nv-action="quick-skip"]');
    await waitSlide(page, 'leit.s5', 15_000);
    const skipMs = Date.now() - t1;
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('leit.s5');
    expect(skipMs).toBeLessThan(1500);
    console.log(
      `[F8.07] Auto: segurou ${held.toFixed(0)} ms (alvo 1500); ▶ discreto em ${idle} ms (alvo 800); Pular s3→s5 em ${skipMs} ms`,
    );
    await ctx.close();
  }, 180_000);

  it('tela cheia: a opção liga na hora; fechar e reabrir o navegador → volta no 1º clique', async (t) => {
    if (!edgeOk || !main) return t.skip();
    const profile = temp('vnbobo-f807-fs-');
    let { ctx, page } = await open(profile);
    await play(page, main, 'leit.s1');
    await openSettings(page);
    await page.focus('[data-nv-action="fullscreen-pref"]');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.fullscreenElement !== null, undefined, { timeout: 5000 });
    await page.waitForTimeout(500);
    await ctx.close();
    ({ ctx, page } = await open(profile));
    await page.goto(`${main.url}?seed=f807&slide=leit.s1`);
    await waitReady(page);
    expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    expect(await page.evaluate(() => window.__vnbobo?.vn?.()?.fullscreenPending)).toBe(true);
    await page.click('[data-nv-action="tap-to-play"]');
    await page.waitForFunction(() => document.fullscreenElement !== null, undefined, { timeout: 5000 });
    await waitSlide(page, 'leit.s1');
    await ctx.close();
  }, 120_000);

  it('apresentação comum: espaço/→/PageDown = clique, ←/PageUp voltam, Enter e F5 não avançam', async (t) => {
    if (!edgeOk || !plain) return t.skip();
    const { ctx, page } = await open(temp('vnbobo-f807-pres-'));
    const log = watchPage(page);
    await play(page, plain, 'pres.s1');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const slide = (): Promise<string | null | undefined> => page.evaluate(() => window.__vnbobo?.slide());
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    expect(await slide()).toBe('pres.s1');
    await page.keyboard.press('ArrowRight');
    await waitSlide(page, 'pres.s2');
    await page.waitForTimeout(300);
    // o 1º clique do s2 dispara o grupo 'Ao Clicar' e FICA no s2 (W19, PPTX-01); o clique seguinte (mouse) sai
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(400);
    expect(await slide()).toBe('pres.s2');
    const fp = await page.evaluate(() => window.__vnbobo?.freePoint?.());
    if (!fp) throw new Error('sem ponto livre no s2');
    await page.mouse.click(fp.x, fp.y);
    await waitSlide(page, 'pres.s3');
    await page.waitForTimeout(200);
    await page.keyboard.press('F5'); // gravação rápida: não é clique
    await page.waitForTimeout(400);
    expect(await slide()).toBe('pres.s3');
    await page.keyboard.press('Space');
    await waitSlide(page, 'pres.s4');
    await page.waitForTimeout(200);
    await page.keyboard.press('ArrowLeft');
    await waitSlide(page, 'pres.s3');
    await page.waitForTimeout(200);
    await page.keyboard.press('PageUp');
    await waitSlide(page, 'pres.s2');
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 120_000);
});
