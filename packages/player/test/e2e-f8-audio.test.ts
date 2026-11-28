// @vitest-environment node
/**
 * F8.08 no Edge (build de PRODUÇÃO, Android emulado 800×360, política de autoplay real): volume geral e estado vazio
 * honesto. Projetos SINTÉTICOS numa pasta temporária: a fixture `minimal` + quatro WAV de 1 s gerados aqui (faixa de
 * BGM, mídia de slide em `loop` = canal Música, mídia de slide sem `loop` = canal Efeitos, som da ação `sound`).
 *
 * O gancho `audioChannels()` é do `app.ts` (plantão): este teste faz o PRÓPRIO build de produção com o gancho montado
 * por um plugin do Vite (uma linha no objeto do host das telas, como o pedido da F8.08); depois de ligado no `app.ts`,
 * o plugin não muda nada. Medido: os ganhos do Web Audio (mestre → destino; Música/Efeitos → mestre; a voz da BGM e a
 * fonte do `sound` em qual canal), o volume dos elementos da mídia de slide (`MediaSpec.volume × mestre × canal`), a
 * persistência depois de recarregar, o aviso sem áudio e o console. Portas 6020–6029 (F8.08). Pulado sem o Edge.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PLAYER_DIR,
  REPO_ROOT,
  androidContext,
  launchEdge,
  tapSelector,
  trackMedia,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const FIXTURE_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
const BGM = 'b2b2b2b2b2b2b2b2';
const LOOP = 'a1a1a1a1a1a1a1a1';
const ONCE = 'd4d4d4d4d4d4d4d4';
const SND = 'c3c3c3c3c3c3c3c3';
const PORT_AUDIO = 6020;
const PORT_EMPTY = 6021;
/** Com `VNBOBO_F808_SHOT`: onde guardar a captura da tela vazia (pasta privada, fora do git). */
const SHOT_DIR = resolve(REPO_ROOT, 'local/.cache/f8c/F8.08.impl');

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

/** s1: BGM "Tema" + mídia em loop (Música) + mídia sem loop (Efeitos) + `sound` (Efeitos); s2 vazio. */
function makeAudioProject(dir: string): void {
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8')) as Project;
  for (const [id, hz] of [
    [BGM, 220],
    [LOOP, 330],
    [ONCE, 440],
    [SND, 550],
  ] as const) {
    const wav = toneWav(1, hz);
    writeFileSync(join(dir, `assets/${id}.wav`), wav);
    p.assets[id] = {
      kind: 'audio',
      mime: 'audio/wav',
      file: `assets/${id}.wav`,
      bytes: wav.length,
      durationMs: 1000,
      originalName: `${id}.wav`,
      origin: [{ file: 'sintetico', part: `${id}.wav` }],
    };
  }
  p.tracks = [{ id: 'Tema', asset: BGM, loop: true }];
  const media = (n: number, asset: string, loop: boolean): Slide['objects'][number] => ({
    id: `demo.s1/${n}`,
    name: `Som ${n}`,
    kind: 'media',
    x: 10 + n * 50,
    y: 10,
    w: 40,
    h: 40,
    media: { asset, type: 'audio', loop, volume: 1 },
  });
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
    objects: [media(1, LOOP, true), media(2, ONCE, false)],
    onEnter: [
      { do: 'media', target: 'demo.s1/1', op: 'play' },
      { do: 'media', target: 'demo.s1/2', op: 'play' },
      { do: 'sound', asset: SND },
    ],
  });
  const slides = [s1, simple('demo.s2')];
  const ch = p.chapters[0] as Project['chapters'][number];
  ch.start = 'demo.s1';
  delete ch.pauseSlide;
  ch.sections = [
    { id: 'main', title: 'Principal', file: 'chapters/demo/main.json', slides: slides.map((s) => s.id), hidden: [] },
  ];
  p.start = 'demo.s1';
  const sec: SectionFile = { format: 'novelo/1', chapter: 'demo', section: 'main', slides };
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(join(dir, 'chapters/demo/main.json'), JSON.stringify(sec));
}

/** O gancho do plantão (pedido da F8.08), montado no build deste teste. */
const HOOK_ANCHOR = 'applyVolumes: () => this.applyVolumes(),';
function hookPlugin(): { name: string; enforce: 'pre'; transform(code: string, id: string): string | null } {
  return {
    name: 'f8-08-audio-channels-hook',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('/player/src/app.ts')) return null;
      if (code.includes('audioChannels')) return null; // já ligado no app.ts
      if (!code.includes(HOOK_ANCHOR)) throw new Error('F8.08: o ponto do gancho mudou no app.ts');
      return (
        "import { projectAudioChannels as __f808 } from './settings/audio.ts';\n" +
        code.replace(HOOK_ANCHOR, `${HOOK_ANCHOR}\n      audioChannels: () => __f808(this.project),`)
      );
    },
  };
}

/** Build de produção do player com o gancho (pasta temporária). */
async function buildWithHook(): Promise<string> {
  const out = mkdtempSync(join(tmpdir(), 'vnbobo-f808-player-'));
  const { build } = await import('vite');
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({
      root: PLAYER_DIR,
      configFile: join(PLAYER_DIR, 'vite.config.ts'),
      mode: 'production',
      logLevel: 'warn',
      plugins: [hookPlugin()],
      build: { outDir: out, emptyOutDir: true, sourcemap: false },
    });
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
  return out;
}

/** Antes de carregar: guarda cada GainNode e cada `connect` (de quem, para quem). */
async function trackAudioGraph(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __f808: { from: AudioNode; to: AudioNode | AudioParam }[] };
    w.__f808 = [];
    const orig = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      w.__f808.push({ from: this, to: a[0] as AudioNode });
      return orig.apply(this, a);
    } as typeof AudioNode.prototype.connect;
  });
}

interface Measure {
  master: number | null;
  music: number | null;
  sfx: number | null;
  /** A voz da BGM liga (por um ganho próprio) no canal Música? */
  bgmOnMusic: boolean;
  /** A fonte do `sound` liga (por um ganho próprio) no canal Efeitos? */
  soundOnSfx: boolean;
  loopVolume: number | null;
  onceVolume: number | null;
}

async function measure(page: Page): Promise<Measure> {
  return page.evaluate(
    ({ loop, once }) => {
      const w = window as unknown as {
        __f808: { from: AudioNode; to: AudioNode }[];
        __nvMedia: HTMLMediaElement[];
      };
      const edges = w.__f808;
      const master = edges.find((e) => e.to instanceof AudioDestinationNode && e.from instanceof GainNode)?.from;
      const buses = master ? edges.filter((e) => e.to === master && e.from instanceof GainNode).map((e) => e.from) : [];
      /** O canal em que uma fonte do tipo `kind` cai (fonte → ganho dela → canal). */
      const busOf = (kind: typeof MediaElementAudioSourceNode | typeof AudioBufferSourceNode): AudioNode | null => {
        for (const e of edges) {
          if (!(e.from instanceof kind)) continue;
          const next = edges.find((x) => x.from === e.to && buses.includes(x.to));
          if (next) return next.to;
        }
        return null;
      };
      const musicBus = busOf(MediaElementAudioSourceNode);
      const sfxBus = busOf(AudioBufferSourceNode);
      const vol = (asset: string): number | null =>
        w.__nvMedia.find((m) => (m.getAttribute('src') ?? '').includes(asset))?.volume ?? null;
      return {
        master: master ? (master as GainNode).gain.value : null,
        music: musicBus ? (musicBus as GainNode).gain.value : null,
        sfx: sfxBus ? (sfxBus as GainNode).gain.value : null,
        bgmOnMusic: musicBus !== null,
        soundOnSfx: sfxBus !== null && sfxBus !== musicBus,
        loopVolume: vol(loop),
        onceVolume: vol(once),
      };
    },
    { loop: LOOP, once: ONCE },
  );
}

const action = (id: string): string => `[data-nv-action="${id}"]`;

async function toTitle(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await waitReady(page);
  await tapSelector(page, action('tap-to-play'));
  await waitScreen(page, 'title');
}

async function setRange(page: Page, id: string, v: number): Promise<void> {
  await page.evaluate(
    ({ sel, val }) => {
      const el = document.querySelector<HTMLInputElement>(sel);
      if (!el) throw new Error(`sem ${sel}`);
      el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { sel: action(id), val: v },
  );
}

const values = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLInputElement>('input[data-nv-action^="volume-"]')].map((i) => [
        i.dataset.nvAction ?? '?',
        i.value,
      ]),
    ),
  );

let browser: Browser | null = null;
let audioServed: Served | null = null;
let emptyServed: Served | null = null;
const dirs: string[] = [];

beforeAll(async () => {
  browser = await launchEdge({ realAutoplay: true });
  if (!browser) return;
  const audioDir = mkdtempSync(join(tmpdir(), 'vnbobo-f808-audio-'));
  const emptyDir = mkdtempSync(join(tmpdir(), 'vnbobo-f808-empty-'));
  makeAudioProject(audioDir);
  cpSync(FIXTURE_DIR, emptyDir, { recursive: true });
  const playerDir = await buildWithHook();
  dirs.push(audioDir, emptyDir, playerDir);
  audioServed = await serveProject({ projectDir: audioDir, playerDir, port: PORT_AUDIO });
  emptyServed = await serveProject({ projectDir: emptyDir, playerDir, port: PORT_EMPTY });
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await audioServed?.close();
  await emptyServed?.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}, 180_000);

describe('F8.08 no Edge (build de produção com o gancho, Android 800×360)', () => {
  it('geral/música/efeitos: canal certo, ao vivo, e persistem depois de recarregar', async (t) => {
    if (!browser || !audioServed) return t.skip();
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      await trackMedia(page);
      await trackAudioGraph(page);
      const log = watchPage(page);
      await toTitle(page, `${audioServed.url}?seed=f808`);
      await tapSelector(page, action('settings'));
      await page.waitForSelector(action('volume-master'));
      const rows = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLInputElement>('input[data-nv-action^="volume-"]')].map((i) => ({
          id: i.dataset.nvAction,
          label: i.parentElement?.textContent,
          h: Math.round(i.parentElement?.getBoundingClientRect().height ?? 0),
        })),
      );
      expect(rows.map((r) => [r.id, r.label])).toEqual([
        ['volume-master', 'Volume geral'],
        ['volume-music', 'Música'],
        ['volume-sfx', 'Efeitos'],
      ]);
      for (const r of rows) expect(r.h, `alvo de toque ${r.id}`).toBeGreaterThanOrEqual(44);
      await setRange(page, 'volume-master', 50);
      await setRange(page, 'volume-music', 80);
      await setRange(page, 'volume-sfx', 40);
      await tapSelector(page, action('back'));
      await waitScreen(page, 'title');
      await tapSelector(page, action('new-game'));
      await waitSlide(page, 'demo.s1');
      await page.waitForTimeout(700);
      const first = await measure(page);

      // ao vivo: pausa nativa → Configurações → geral 100
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await page.waitForSelector(action('settings'));
      await tapSelector(page, action('settings'));
      await page.waitForSelector(action('volume-master'));
      await setRange(page, 'volume-master', 100);
      await page.waitForTimeout(200);
      const live = await measure(page);
      await page.waitForTimeout(400); // a gravação do perfil (fim do arrasto = na hora)

      // recarregar: os valores voltam na tela e no motor
      await toTitle(page, `${audioServed.url}?seed=f808`);
      await tapSelector(page, action('settings'));
      await page.waitForSelector(action('volume-master'));
      const persisted = await values(page);
      await tapSelector(page, action('back'));
      await waitScreen(page, 'title');
      await tapSelector(page, action('new-game'));
      await waitSlide(page, 'demo.s1');
      await page.waitForTimeout(700);
      const reloaded = await measure(page);
      console.log('[F8.08] Edge:', JSON.stringify({ rows, first, live, persisted, reloaded }));

      expect(first).toMatchObject({ master: 0.5, bgmOnMusic: true, soundOnSfx: true });
      expect(first.music).toBeCloseTo(0.8, 5);
      expect(first.sfx).toBeCloseTo(0.4, 5);
      expect(first.loopVolume).toBeCloseTo(0.5 * 0.8, 5); // mídia em loop = Música
      expect(first.onceVolume).toBeCloseTo(0.5 * 0.4, 5); // mídia sem loop = Efeitos
      expect(live.master).toBe(1);
      expect(live.loopVolume).toBeCloseTo(0.8, 5);
      expect(live.onceVolume).toBeCloseTo(0.4, 5);
      expect(persisted).toEqual({ 'volume-master': '100', 'volume-music': '80', 'volume-sfx': '40' });
      expect(reloaded).toMatchObject({ master: 1, bgmOnMusic: true, soundOnSfx: true });
      expect(reloaded.music).toBeCloseTo(0.8, 5);
      expect(reloaded.sfx).toBeCloseTo(0.4, 5);
      expect(reloaded.loopVolume).toBeCloseTo(0.8, 5);
      expect(log.pageErrors).toEqual([]);
      expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 120_000);

  it('projeto sem faixas: nenhum controle de volume, o aviso e 0 erro no console', async (t) => {
    if (!browser || !emptyServed) return t.skip();
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      const log = watchPage(page);
      await toTitle(page, `${emptyServed.url}?seed=f808`);
      await tapSelector(page, action('settings'));
      await page.waitForSelector(action('audio-empty'));
      const seen = await page.evaluate(() => ({
        ranges: document.querySelectorAll('[data-nv-action^="volume-"]').length,
        note: document.querySelector('[data-nv-action="audio-empty"]')?.textContent ?? null,
        role: document.querySelector('[data-nv-action="audio-empty"]')?.getAttribute('role') ?? null,
      }));
      if (process.env.VNBOBO_F808_SHOT) {
        mkdirSync(SHOT_DIR, { recursive: true });
        await page.screenshot({ path: join(SHOT_DIR, 'settings-sem-audio-800x360.png') });
      }
      await tapSelector(page, action('back'));
      await waitScreen(page, 'title');
      await tapSelector(page, action('new-game'));
      await page.waitForFunction(() => window.__vnbobo?.slide() !== null, undefined, { timeout: 15_000 });
      await page.waitForTimeout(500);
      console.log('[F8.08] Edge sem áudio:', JSON.stringify({ seen, console: log.console, errors: log.pageErrors }));
      expect(seen).toEqual({ ranges: 0, note: 'Este jogo não tem áudio nesta versão', role: 'note' });
      expect(log.pageErrors).toEqual([]);
      expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 120_000);
});
