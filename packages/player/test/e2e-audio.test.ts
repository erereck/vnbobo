// @vitest-environment node
/**
 * Áudio e laço de quadros no Microsoft Edge com a política de autoplay REAL do Chrome Android
 * (sem `--autoplay-policy=no-user-gesture-required`): o som só pode tocar depois do gesto
 * "Toque para jogar". Projeto SINTÉTICO (fixture `minimal` + dois WAV gerados aqui: um tom de
 * BGM e um tom de mídia de slide com `playAcrossSlides`), numa pasta temporária.
 *
 * Cobre o que a revisão adversarial achou e os testes em happy-dom não viam:
 * - BGM toca depois do toque (Web Audio destravado no gesto);
 * - CARRY (`playAcrossSlides = 3`): a mídia continua tocando — conectada ao documento, no
 *   contêiner do motor — nos 2 slides seguintes e para ao entrar no 3º (antes, o motor
 *   DESANEXAVA o elemento e o navegador o pausava na hora);
 * - pausa/retomada (botão ❚❚ + "Despausar" da sobreposição, e Esc) não multiplica o laço de
 *   quadros do jogo (antes: 60 → 120 → 359 → 661 quadros/s depois de 1/5/10 "Despausar").
 * Pulado se o Edge não estiver instalado.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  mediaSamples,
  tapObject,
  tapSelector,
  trackMedia,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
  type MediaSample,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const FIXTURE_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
const CARRY_ASSET = 'a1a1a1a1a1a1a1a1';
const BGM_ASSET = 'b2b2b2b2b2b2b2b2';

/** WAV PCM 16 bits mono com um tom (sintético). */
function toneWav(seconds: number, hz: number, rate = 8000): Buffer {
  const n = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 6000), 44 + i * 2);
  return buf;
}

/** Pasta de projeto sintética: s1 (BGM + mídia carry 3) → s2 → s3 → s4; s9 = slide de pausa. */
function makeProject(dir: string): void {
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8')) as Project;
  const carry = toneWav(8, 440);
  const bgm = toneWav(3, 220);
  writeFileSync(join(dir, `assets/${CARRY_ASSET}.wav`), carry);
  writeFileSync(join(dir, `assets/${BGM_ASSET}.wav`), bgm);
  const audio = (id: string, bytes: number, durationMs: number): Project['assets'][string] => ({
    kind: 'audio',
    mime: 'audio/wav',
    file: `assets/${id}.wav`,
    bytes,
    durationMs,
    originalName: `${id}.wav`,
    origin: [{ file: 'sintetico', part: `${id}.wav` }],
  });
  p.assets[CARRY_ASSET] = audio(CARRY_ASSET, carry.length, 8000);
  p.assets[BGM_ASSET] = audio(BGM_ASSET, bgm.length, 3000);
  p.tracks = [{ id: 'Tema', asset: BGM_ASSET, loop: true }];
  const simple = (id: string, extra: Partial<Slide> = {}): Slide => ({
    id,
    hidden: false,
    background: { type: 'solid', color: '#202830' },
    objects: [],
    advance: { onClick: false },
    ...extra,
  });
  const s1 = simple('demo.s1', {
    bgm: { track: 'Tema' },
    objects: [
      {
        id: 'demo.s1/1',
        name: 'Som',
        kind: 'media',
        x: 10,
        y: 10,
        w: 40,
        h: 40,
        media: { asset: CARRY_ASSET, type: 'audio', loop: true, volume: 0.5, playAcrossSlides: 3 },
      },
    ],
    onEnter: [{ do: 'media', target: 'demo.s1/1', op: 'play' }],
  });
  const resume = simple('demo.s9', {
    hidden: true,
    objects: [
      {
        id: 'demo.s9/1',
        name: 'Despausar',
        kind: 'shape',
        x: 380,
        y: 220,
        w: 200,
        h: 100,
        ui: true,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#3366CC' },
        on: { click: [{ do: 'resume' }] },
      },
    ],
  });
  const slides = [s1, simple('demo.s2'), simple('demo.s3'), simple('demo.s4'), resume];
  const ch = p.chapters[0] as Project['chapters'][number];
  ch.start = 'demo.s1';
  ch.pauseSlide = 'demo.s9';
  ch.sections = [
    {
      id: 'main',
      title: 'Principal',
      file: 'chapters/demo/main.json',
      slides: slides.map((s) => s.id),
      hidden: ['demo.s9'],
    },
  ];
  p.start = 'demo.s1';
  const sec: SectionFile = { format: 'novelo/1', chapter: 'demo', section: 'main', slides };
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(join(dir, 'chapters/demo/main.json'), JSON.stringify(sec));
}

let browser: Browser | null = null;
let served: Served | null = null;
let dir = '';

beforeAll(async () => {
  browser = await launchEdge({ realAutoplay: true });
  if (!browser) return;
  dir = mkdtempSync(join(tmpdir(), 'vnbobo-audio-'));
  makeProject(dir);
  const playerDir = await buildPlayerOnce();
  served = await serveProject({ projectDir: dir, playerDir });
}, 300_000); // o build do player (vite) passa de 1 min com a máquina carregada

// fechar o Edge pode passar de 10 s com o portão GLOBAL rodando tudo em paralelo (T13)
afterAll(async () => {
  await browser?.close();
  await served?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
}, 180_000); // P02 (W9): com a máquina carregada o `browser.close()` passou de 60 s

const byAsset = (all: MediaSample[], asset: string): MediaSample[] => all.filter((m) => m.src.includes(asset));

/** Quadros do jogo por segundo e `requestAnimationFrame` do navegador no mesmo intervalo. */
async function frameRates(page: Page): Promise<{ game: number; raf: number }> {
  return page.evaluate(
    () =>
      new Promise<{ game: number; raf: number }>((done) => {
        const g = window.__vnbobo?.game?.();
        const f0 = g?.stats().frames ?? 0;
        const t0 = performance.now();
        let n = 0;
        const tick = (): void => {
          n++;
          const dt = performance.now() - t0;
          if (dt < 1500) requestAnimationFrame(tick);
          else done({ game: (((g?.stats().frames ?? 0) - f0) * 1000) / dt, raf: (n * 1000) / dt });
        };
        requestAnimationFrame(tick);
      }),
  );
}

describe('áudio e laço no Edge (política de autoplay real, Android emulado)', () => {
  it('BGM depois do toque; carry atravessa 2 slides e para no 3º; pausa/retomada não multiplica o laço', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    await trackMedia(page);
    const log = watchPage(page);
    await page.goto(`${served.url}?seed=audio`);
    await waitReady(page);
    // nada toca antes do gesto
    expect((await mediaSamples(page)).filter((m) => !m.paused)).toEqual([]);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="new-game"]');
    await waitSlide(page, 'demo.s1');
    await page.waitForTimeout(1200);
    const at1 = await mediaSamples(page);
    const bgm1 = byAsset(at1, BGM_ASSET).find((m) => !m.paused);
    const carry1 = byAsset(at1, CARRY_ASSET).find((m) => !m.paused);
    expect(bgm1, 'BGM tocando depois do toque').toBeTruthy();
    expect(carry1, 'mídia do slide tocando').toBeTruthy();
    const carryIndex = (carry1 as MediaSample).i;
    const carryNow = async (): Promise<MediaSample> => (await mediaSamples(page))[carryIndex] as MediaSample;

    // s2 e s3: a mídia CONTINUA (no documento, no contêiner do carry, tempo andando)
    const progress: { slide: string; t: number; paused: boolean; connected: boolean; inCarry: boolean }[] = [];
    for (const id of ['demo.s2', 'demo.s3']) {
      await page.evaluate((sid) => window.__vnbobo?.goto(sid), id);
      await waitSlide(page, id);
      const a = await carryNow();
      await page.waitForTimeout(700);
      const b = await carryNow();
      progress.push({ slide: id, t: b.t, paused: b.paused, connected: b.connected, inCarry: b.inCarry });
      expect(b.paused, `carry pausado em ${id}`).toBe(false);
      expect(b.connected).toBe(true);
      expect(b.inCarry).toBe(true);
      expect(b.t).toBeGreaterThan(a.t + 0.3);
    }
    // s4 = 3ª entrada: para e sai do documento
    await page.evaluate(() => window.__vnbobo?.goto('demo.s4'));
    await waitSlide(page, 'demo.s4');
    await page.waitForTimeout(300);
    const stopped = await carryNow();
    expect(stopped.paused).toBe(true);
    expect(stopped.connected).toBe(false);
    expect(await page.evaluate(() => window.__vnbobo?.game?.()?.state.bgm?.track)).toBe('Tema');

    // pausa: ❚❚ → sobreposição → "Despausar" (toque de verdade), 5 vezes; depois Esc/Esc 5 vezes
    const before = await frameRates(page);
    for (let i = 0; i < 5; i++) {
      await tapSelector(page, '.nvp-pausebtn');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.view?.slide.id === 'demo.s9');
      await page.waitForTimeout(100);
      await tapObject(page, 'demo.s9/1');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false);
    }
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await page.waitForTimeout(80);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false);
    }
    const after = await frameRates(page);
    console.log(
      '[T10] áudio/laço (Edge, autoplay real):',
      JSON.stringify({
        bgm: { t: bgm1?.t },
        carry: progress,
        carryStopped: { paused: stopped.paused, connected: stopped.connected },
        frameRates: { before, after },
      }),
    );
    expect(after.game).toBeLessThan(after.raf * 1.25 + 5);
    expect(after.game).toBeGreaterThan(after.raf * 0.75 - 5);
    // a BGM voltou a tocar depois da pausa
    await page.waitForTimeout(500);
    const bgmEnd = byAsset(await mediaSamples(page), BGM_ASSET).filter((m) => !m.paused);
    expect(bgmEnd.length).toBe(1);
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
    await ctx.close();
  }, 120_000);
});
