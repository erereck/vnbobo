// @vitest-environment happy-dom
/**
 * F8.08 — volume geral e estado vazio honesto (`src/settings/audio.ts`). Projetos SINTÉTICOS (a fixture `minimal` com
 * assets de áudio inventados). O gancho `audioChannels()` do host é do `app.ts` (plantão): aqui ele é MONTADO no host
 * das telas do app de verdade (o mesmo objeto que o `app.ts` passa ao `PlayerScreens`), como o plantão vai ligar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerPrefs, PlayerProfile, Project } from '@vnbobo/format';
import { createMemoryBackend, createSaveStore, type AudioContextLike, type KeyValueBackend } from '@vnbobo/runtime';
import type { PlayerApp } from '../src/index.ts';
import { PlayerScreens, UiLayer, type ScreensHost } from '../src/screens.ts';
import {
  NO_AUDIO_TEXT,
  projectAudioChannels,
  volumeRanges,
  type AudioChannels,
  type AudioSettingsHost,
} from '../src/settings/audio.ts';
import { boot, click, defaultFiles, destroyApps, fixtureProject, until } from './support/boot.ts';

afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
});

const AUDIO = (id: string): Project['assets'][string] => ({
  kind: 'audio',
  mime: 'audio/wav',
  file: `assets/${id}.wav`,
  bytes: 100,
  durationMs: 1000,
  originalName: `${id}.wav`,
  origin: [{ file: 'sintetico', part: `${id}.wav` }],
});
const BGM = 'b2b2b2b2b2b2b2b2';
const SND = 'c3c3c3c3c3c3c3c3';

function withAudio(p: Project, opts: { track?: boolean; sound?: boolean; video?: boolean }): Project {
  if (opts.track) {
    p.assets[BGM] = AUDIO(BGM);
    p.tracks = [{ id: 'Tema', asset: BGM, loop: true }];
  }
  if (opts.sound) p.assets[SND] = AUDIO(SND);
  if (opts.video) p.assets[SND] = { ...AUDIO(SND), kind: 'video', mime: 'video/mp4', file: `assets/${SND}.mp4` };
  return p;
}

describe('projectAudioChannels — os canais que o projeto usa', () => {
  it('a tabela', () => {
    const cases: [string, Project, AudioChannels][] = [
      ['sem asset de áudio (só imagem)', fixtureProject(), { music: false, sfx: false }],
      ['só faixa', withAudio(fixtureProject(), { track: true }), { music: true, sfx: false }],
      // a mídia de slide pode cair na Música (`loop`) — só o slide sabe
      ['só som/mídia fora das faixas', withAudio(fixtureProject(), { sound: true }), { music: true, sfx: true }],
      ['vídeo (tem som)', withAudio(fixtureProject(), { video: true }), { music: true, sfx: true }],
      ['faixa + som', withAudio(fixtureProject(), { track: true, sound: true }), { music: true, sfx: true }],
    ];
    for (const [name, p, want] of cases) expect(projectAudioChannels(p), name).toEqual(want);
  });
});

/** Host mínimo das telas (sem jogo) com o gancho opcional. */
async function miniHost(
  channels?: AudioChannels,
): Promise<{ host: AudioSettingsHost; prefs: PlayerPrefs; applied: number[] }> {
  const project = fixtureProject();
  const storage = createSaveStore(project.id, createMemoryBackend());
  const profile: PlayerProfile = await storage.profile();
  const root = document.createElement('div');
  document.body.appendChild(root);
  const applied: number[] = [];
  const host: AudioSettingsHost = {
    doc: document,
    ui: new UiLayer(root),
    project,
    storage,
    prefs: () => profile.prefs,
    game: () => null,
    track: (s) => ({ close: () => s.close(), back: () => s.close() }),
    clearScreens: () => undefined,
    loadSave: () => Promise.resolve(),
    persistProfile: () => undefined,
    applyVolumes: () => applied.push(profile.prefs.volume?.master ?? 1),
    ...(channels ? { audioChannels: () => channels } : {}),
  };
  return { host, prefs: profile.prefs, applied };
}

const ids = (els: HTMLElement[]): string[] =>
  els.map(
    (e) =>
      e.querySelector('[data-nv-action]')?.getAttribute('data-nv-action') ?? e.getAttribute('data-nv-action') ?? '?',
  );

describe('volumeRanges — o que a tela mostra', () => {
  const range = (screens: PlayerScreens) => (label: string, get: () => number, set: (v: number) => void, id: string) =>
    screens.range(label, get, set, id);

  it('host sem o gancho: Volume geral + Música + Efeitos (projetos de antes: os dois de sempre continuam)', async () => {
    const { host } = await miniHost();
    const els = volumeRanges(host, range(new PlayerScreens(host)));
    expect(ids(els)).toEqual(['volume-master', 'volume-music', 'volume-sfx']);
    expect(els.map((e) => e.textContent)).toEqual(['Volume geral', 'Música', 'Efeitos']);
  });

  it('com o gancho: só os canais usados; sem nenhum, o aviso e NENHUM deslizante', async () => {
    const music = await miniHost({ music: true, sfx: false });
    expect(ids(volumeRanges(music.host, range(new PlayerScreens(music.host))))).toEqual([
      'volume-master',
      'volume-music',
    ]);
    const none = await miniHost({ music: false, sfx: false });
    const els = volumeRanges(none.host, range(new PlayerScreens(none.host)));
    expect(els).toHaveLength(1);
    const note = els[0] as HTMLElement;
    expect(note.getAttribute('data-nv-action')).toBe('audio-empty');
    expect(note.getAttribute('role')).toBe('note');
    expect(note.textContent).toBe(NO_AUDIO_TEXT);
    expect(note.querySelector('input')).toBeNull();
  });

  it('o deslizante grava no campo do canal e chama applyVolumes', async () => {
    const { host, prefs, applied } = await miniHost({ music: true, sfx: true });
    const els = volumeRanges(host, range(new PlayerScreens(host)));
    const set = (id: string, v: string): void => {
      const input = els.map((e) => e.querySelector('input')).find((i) => i?.dataset.nvAction === id);
      if (!input) throw new Error(id);
      input.value = v;
      input.dispatchEvent(new Event('change'));
    };
    set('volume-master', '50');
    set('volume-music', '80');
    set('volume-sfx', '40');
    expect(prefs.volume).toEqual({ master: 0.5, music: 0.8, sfx: 0.4 });
    expect(applied).toEqual([0.5, 0.5, 0.5]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// No app de verdade (bootPlayer + motor de áudio com Web Audio falso que guarda os ganhos)
// ---------------------------------------------------------------------------------------------------------------------

interface Graph {
  gains: { gain: { value: number }; to: unknown[] }[];
  destination: object;
}

/** Web Audio falso que guarda cada GainNode e a quem ele se liga. */
function recordingAudio(): { graph: Graph; context: () => AudioContextLike } {
  const graph: Graph = { gains: [], destination: {} };
  const param = (): {
    value: number;
    setValueAtTime(): void;
    linearRampToValueAtTime(): void;
    cancelScheduledValues(): void;
  } => ({
    value: 1,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const context = (): AudioContextLike =>
    ({
      state: 'running',
      currentTime: 0,
      destination: graph.destination,
      resume: () => Promise.resolve(),
      suspend: () => Promise.resolve(),
      close: () => Promise.resolve(),
      createGain: () => {
        const g = { gain: param(), to: [] as unknown[], connect: (n: unknown) => g.to.push(n), disconnect() {} };
        graph.gains.push(g);
        return g;
      },
      decodeAudioData: () => Promise.resolve({}),
      createBufferSource: () => ({ connect() {}, start() {}, stop() {}, disconnect() {} }),
      createMediaElementSource: () => ({ connect() {} }),
    }) as unknown as AudioContextLike;
  return { graph, context };
}

/** Mestre (liga no destino) e os canais (ligam no mestre, na ordem do motor: música, efeitos). */
function busValues(graph: Graph): { master: number; music: number; sfx: number } {
  const master = graph.gains.find((g) => g.to.includes(graph.destination));
  if (!master) throw new Error('sem o mestre');
  const channels = graph.gains.filter((g) => g.to.includes(master));
  const [music, sfx] = channels;
  if (!music || !sfx) throw new Error('sem os canais');
  return { master: master.gain.value, music: music.gain.value, sfx: sfx.gain.value };
}

/** Monta o gancho do plantão no host das telas do app (o objeto que o `app.ts` passa ao `PlayerScreens`). */
function mountHook(app: PlayerApp): void {
  const screens = (app as unknown as { screens: { s: ScreensHost & AudioSettingsHost } }).screens;
  const host = screens.s;
  host.audioChannels = () => projectAudioChannels(host.project);
}

async function openSettings(app: PlayerApp, root: HTMLElement): Promise<void> {
  await until(() => app.hooks.screen?.() === 'title');
  click(root, 'settings');
  await until(() => root.querySelector('.nvp-settings-screen') !== null);
}

const input = (root: HTMLElement, id: string): HTMLInputElement | null =>
  root.querySelector<HTMLInputElement>(`[data-nv-action="${id}"]`);

function setRange(root: HTMLElement, id: string, v: string): void {
  const el = input(root, id);
  if (!el) throw new Error(`sem ${id}`);
  el.value = v;
  el.dispatchEvent(new Event('change'));
}

async function profileOf(backend: KeyValueBackend): Promise<PlayerProfile> {
  return createSaveStore('minimal', backend).profile();
}

describe('no app (gancho montado localmente)', () => {
  it('geral/música/efeitos: aplicam no canal certo e persistem depois de recarregar', async () => {
    const files = defaultFiles();
    files['project.json'] = withAudio(fixtureProject(), { track: true, sound: true });
    const backend = createMemoryBackend();
    const a1 = recordingAudio();
    const b1 = await boot('', { files, backend, deps: { audioContext: a1.context } });
    mountHook(b1.app);
    await openSettings(b1.app, b1.root);
    expect(input(b1.root, 'volume-master')?.value).toBe('100');
    setRange(b1.root, 'volume-master', '50');
    setRange(b1.root, 'volume-music', '80');
    setRange(b1.root, 'volume-sfx', '40');
    expect(busValues(a1.graph)).toEqual({ master: 0.5, music: 0.8, sfx: 0.4 });
    await vi.waitFor(async () =>
      expect((await profileOf(backend)).prefs.volume).toEqual({ master: 0.5, music: 0.8, sfx: 0.4 }),
    );
    destroyApps();

    // "recarregar": outro app no mesmo armazenamento — o motor novo nasce com os volumes do perfil
    const a2 = recordingAudio();
    const b2 = await boot('', { files, backend, deps: { audioContext: a2.context } });
    mountHook(b2.app);
    expect(busValues(a2.graph)).toEqual({ master: 0.5, music: 0.8, sfx: 0.4 });
    await openSettings(b2.app, b2.root);
    expect(['volume-master', 'volume-music', 'volume-sfx'].map((id) => input(b2.root, id)?.value)).toEqual([
      '50',
      '80',
      '40',
    ]);
  });

  it('perfil de antes (sem `volume`): tudo em 1, como antes', async () => {
    const files = defaultFiles();
    files['project.json'] = withAudio(fixtureProject(), { track: true });
    const a = recordingAudio();
    const b = await boot('', { files, deps: { audioContext: a.context } });
    expect(busValues(a.graph)).toEqual({ master: 1, music: 1, sfx: 1 });
    mountHook(b.app);
    await openSettings(b.app, b.root);
    // só faixa: geral + música
    expect(input(b.root, 'volume-sfx')).toBeNull();
    expect(input(b.root, 'volume-music')?.value).toBe('100');
  });

  it('projeto sem faixas: nenhum controle de volume, o aviso, 0 erro no console', async () => {
    const errors = vi.spyOn(console, 'error');
    const b = await boot('');
    mountHook(b.app);
    await openSettings(b.app, b.root);
    expect(b.root.querySelectorAll('[data-nv-action^="volume-"]')).toHaveLength(0);
    expect(b.root.querySelector('[data-nv-action="audio-empty"]')?.textContent).toBe(NO_AUDIO_TEXT);
    click(b.root, 'back');
    await until(() => b.app.hooks.screen?.() === 'title');
    expect(errors).not.toHaveBeenCalled();
  });
});
