// @vitest-environment happy-dom
/**
 * F8.07 no player (DOM): as Configurações de leitura e acessibilidade (gravam na hora; foco inicial e de volta), o
 * "Alto contraste" das telas nativas pelo handle do tema (o gancho do app montado AQUI — `bindHighContrast`), "Reduzir
 * movimento" na raiz (o render recebe `motion: 'reduced'`), as opções PRÓPRIAS do jogo (flag de perfil → `visibleWhen`
 * no slide seguinte), o ritmo do Auto (`autoStop`), o ▶ discreto (`idleHintMs`), o teclado da apresentação comum e a
 * tela cheia persistente. Projetos SINTÉTICOS (a fixture `vn` do formato + um capítulo de teste).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerProfile, Project, SceneObject, Slide } from '@vnbobo/format';
import {
  createAudioEngine,
  createGame,
  createMemoryBackend,
  createSaveStore,
  resolvingSlideSource,
  type Game,
  type SlideSource,
} from '@vnbobo/runtime';
import { createStage, renderSlide } from '@vnbobo/render';
import { PlayerScreens, UiLayer, VnLayer, type SubScreen } from '../src/screens.ts';
import { IDLE_HINT_CLASS } from '../src/vn.ts';
import {
  FULLSCREEN_OFF_GRACE_MS,
  PREFS_EVENT,
  attachFullscreenPref,
  bindHighContrast,
  gameOptionValue,
  seedGameOptions,
} from '../src/settings/prefs.ts';
import { applyPlayerTheme } from '../src/theme/index.ts';
import { click, fakeAudioContext, until } from './support/boot.ts';
import { vnProject, vnSection } from './support/vn.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
  document.body.innerHTML = '';
});

function rect(id: string, extra: Record<string, unknown> = {}): SceneObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x: 100,
    y: 100,
    w: 100,
    h: 60,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#2F6FDB' },
    ...extra,
  } as SceneObject;
}

const tapSlide = (id: string, extra: Partial<Slide> = {}): Slide => ({
  id,
  hidden: false,
  background: { type: 'solid', color: '#335577' },
  objects: [rect(`${id}/1`)],
  advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
  ...extra,
});

/** A fixture `vn` + o capítulo `leit` com `slides` (o início do jogo). */
function projectWith(
  slides: Slide[],
  player: Partial<Project['player']> = {},
): {
  project: Project;
  all: Map<string, Slide>;
} {
  const project = vnProject();
  project.chapters.push({
    id: 'leit',
    title: 'Leitura',
    start: slides[0]?.id as string,
    kind: 'story',
    sections: [{ id: 'main', title: 'Principal', file: 'chapters/leit/main.json', slides: slides.map((s) => s.id) }],
  } as Project['chapters'][number]);
  Object.assign(project.player, player);
  const all = new Map<string, Slide>([...vnSection().slides, ...slides].map((s) => [s.id, s]));
  return { project, all };
}

interface Rig {
  root: HTMLElement;
  game: Game;
  vn: VnLayer;
  screens: PlayerScreens;
  profile: PlayerProfile;
  saves: { n: number };
}

async function rig(
  project: Project,
  all: Map<string, Slide>,
  prefs: Partial<PlayerProfile['prefs']> = {},
): Promise<Rig> {
  const inner: SlideSource = {
    get: async (id) => {
      const s = all.get(id);
      if (!s) throw new Error(`slide ${id} não existe`);
      return s;
    },
    prefetch: async () => undefined,
    table: async () => null,
  };
  const root = document.createElement('div');
  document.body.appendChild(root);
  const host = document.createElement('div');
  root.appendChild(host);
  const stage = createStage(host, project);
  const ui = new UiLayer(root);
  const storage = createSaveStore(project.id, createMemoryBackend());
  const profile: PlayerProfile = await storage.profile();
  Object.assign(profile.prefs, prefs);
  const audio = createAudioEngine({ context: fakeAudioContext });
  const saves = { n: 0 };
  const persist = (): void => {
    saves.n++;
    void storage.saveProfile(profile);
  };
  let game: Game | null = null;
  let sub: SubScreen | null = null;
  const vn = new VnLayer({
    root,
    stage,
    project,
    ui,
    game: () => game,
    prefs: () => profile.prefs,
    persistProfile: persist,
    inGame: () => true,
    overlayOpen: () => sub !== null,
    portrait: () => false,
    floatingGeometry: () => ({ viewportW: 960, viewportH: 540, scale: 1, offsetX: 0, offsetY: 0, size: 44, margin: 6 }),
    pauseSpot: () => null,
    scale: () => 1,
    refit: () => undefined,
    armHistory: () => undefined,
    toast: (t) => ui.toast(t),
    note: () => undefined,
  });
  game = createGame({
    project,
    slides: resolvingSlideSource(inner, project),
    stage,
    assets: { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' },
    storage,
    audio,
    profile,
    skipTransitions: true,
    canSkip: (id, info) => vn.canSkip(id, info),
  });
  game.on((e) => vn.onEvent(e));
  const screens = new PlayerScreens({
    doc: document,
    ui,
    project,
    storage,
    prefs: () => profile.prefs,
    game: () => game,
    track: (s, onBack, onClose) => {
      const me: SubScreen = {
        close: () => {
          if (sub === me) sub = null;
          onClose?.();
          s.close();
        },
        back: () => {
          me.close();
          onBack();
        },
      };
      sub = me;
      return me;
    },
    clearScreens: () => ui.clear(),
    loadSave: async () => undefined,
    persistProfile: persist,
    applyVolumes: () => undefined,
    settingsExtras: (sc) => ({ before: [], after: sc.vnSettings(vn) }),
    // F8.07 (pedido ao plantão): o perfil vivo para as opções do jogo — montado aqui no teste
    profile: () => profile,
  } as ConstructorParameters<typeof PlayerScreens>[0]);
  const g = game;
  cleanups.push(() => {
    vn.destroy();
    g.destroy();
    ui.destroy();
    stage.destroy();
  });
  return { root, game: g, vn, screens, profile, saves };
}

const action = (root: HTMLElement, id: string): HTMLInputElement =>
  root.querySelector(`[data-nv-action="${id}"]`) as HTMLInputElement;

describe('Configurações de leitura e acessibilidade', () => {
  it('cada preferência grava NA HORA; a opacidade nunca abaixo do mínimo do projeto; foco inicial e de volta', async () => {
    const slides = [tapSlide('leit.s1'), tapSlide('leit.s2')];
    const { project, all } = projectWith(slides, { minBoxOpacity: 0.6 });
    const r = await rig(project, all);
    const origin = document.createElement('button');
    document.body.appendChild(origin);
    origin.focus();
    r.screens.settings(() => undefined);
    for (const id of ['box-opacity', 'high-contrast', 'reduce-motion', 'reduce-shake', 'text-scale', 'text-size'])
      expect(action(r.root, id)).not.toBeNull();
    // foco inicial dentro da tela
    expect(r.root.querySelector('.nvp-settings-screen')?.contains(document.activeElement)).toBe(true);
    const box = action(r.root, 'box-opacity');
    expect([box.min, box.max]).toEqual(['60', '100']);
    let n = r.saves.n;
    box.value = '10'; // o navegador já prende no mínimo; o valor gravado também
    box.dispatchEvent(new Event('change'));
    expect(r.profile.prefs.boxOpacity).toBeGreaterThanOrEqual(0.6);
    expect(r.saves.n).toBeGreaterThan(n);
    box.value = '85';
    box.dispatchEvent(new Event('change'));
    expect(r.profile.prefs.boxOpacity).toBe(0.85);
    const events: string[] = [];
    document.addEventListener(PREFS_EVENT, (e) => events.push((e as CustomEvent).detail.key));
    for (const id of ['high-contrast', 'reduce-motion', 'reduce-shake']) {
      n = r.saves.n;
      action(r.root, id).click();
      expect(r.saves.n).toBeGreaterThan(n);
    }
    expect(r.profile.prefs).toMatchObject({ highContrast: true, reduceMotion: true, reduceShake: true });
    expect(events).toEqual(['highContrast', 'reduceMotion', 'reduceShake']);
    // tamanho contínuo
    const fine = action(r.root, 'text-scale');
    fine.value = '137';
    fine.dispatchEvent(new Event('change'));
    expect(r.profile.prefs.textScale).toBeCloseTo(1.37);
    // desligar volta ao ausente (o perfil de antes da F8 fica igual)
    action(r.root, 'reduce-shake').click();
    expect('reduceShake' in r.profile.prefs).toBe(false);
    click(r.root, 'back');
    await new Promise((ok) => setTimeout(ok, 0));
    expect(document.activeElement).toBe(origin);
  });

  it('"Reduzir movimento" marca a raiz na hora (e na abertura); o slide montado ali não anima a granulação', async () => {
    const { project, all } = projectWith([tapSlide('leit.s1')]);
    const r = await rig(project, all, { reduceMotion: true });
    expect(r.root.getAttribute('data-nv-motion')).toBe('reduced');
    r.screens.settings(() => undefined);
    action(r.root, 'reduce-motion').click();
    expect(r.root.hasAttribute('data-nv-motion')).toBe(false);
    action(r.root, 'reduce-motion').click();
    expect(r.root.getAttribute('data-nv-motion')).toBe('reduced');
    const layer = document.createElement('div');
    r.root.appendChild(layer);
    const slide = tapSlide('leit.s9', { filter: { grain: { amount: 0.3, animated: true } } });
    const v = renderSlide(layer, slide, {
      project,
      assets: { imageUrl: () => '', mediaUrl: () => '' },
      mode: 'player',
    });
    expect(v.root.querySelector('.nv-fl-grain')).not.toBeNull();
    expect(v.root.querySelector('.nv-fl-grain-anim')).toBeNull();
    v.dispose();
  });

  it('"Alto contraste" das telas nativas: o gancho do app (montado aqui) troca a paleta pelo handle do tema', async () => {
    const { project, all } = projectWith([tapSlide('leit.s1')]);
    const r = await rig(project, all);
    const theme = {
      colors: {
        bg: '#101820',
        surface: '#1B2A3A',
        surfaceRaised: '#25384D',
        text: '#F4F1EA',
        textMuted: '#C9C3B6',
        accent: '#E0A43A',
        focus: '#FFD166',
        danger: '#E5484D',
        contrast: {
          bg: '#000000',
          surface: '#000000',
          surfaceRaised: '#1A1A1A',
          text: '#FFFFFF',
          textMuted: '#E6E6E6',
          accent: '#FFD400',
          focus: '#FFFF00',
          danger: '#FF6B6B',
        },
      },
    };
    const handle = applyPlayerTheme(r.root, theme as never);
    const update = vi.spyOn(handle, 'update');
    const off = bindHighContrast(
      document,
      () => r.profile.prefs,
      handle,
      () => theme as never,
    );
    cleanups.push(off, () => handle.dispose());
    const surface = (): string => r.root.style.getPropertyValue('--vnbobo-surface');
    const before = surface();
    r.screens.settings(() => undefined);
    action(r.root, 'high-contrast').click();
    expect(update).toHaveBeenLastCalledWith(theme, { highContrast: true });
    expect(surface()).not.toBe(before);
    action(r.root, 'high-contrast').click();
    expect(update).toHaveBeenLastCalledWith(theme, { highContrast: false });
    expect(surface()).toBe(before);
  });
});

describe('opções PRÓPRIAS do jogo (player.options[] → flag de perfil)', () => {
  it('uma opção muda um `visibleWhen` no slide seguinte; o padrão vale enquanto o jogador não mexe', async () => {
    const slides = [
      tapSlide('leit.s1'),
      tapSlide('leit.s2', { objects: [rect('leit.s2/1', { visibleWhen: 'flag("leitura_calma")' })] }),
    ];
    const { project, all } = projectWith(slides, {
      options: [
        { id: 'leitura_calma', label: 'Leitura calma', group: 'Leitura', default: false },
        { id: 'mostrar_dicas', label: 'Mostrar dicas', default: true },
      ],
    });
    const r = await rig(project, all);
    expect(gameOptionValue(r.profile.flags, { id: 'mostrar_dicas', default: true })).toBe(true);
    expect(seedGameOptions(project.player, r.profile)).toBe(true);
    expect(r.profile.flags).toMatchObject({ leitura_calma: false, mostrar_dicas: true });
    await r.game.start({ slide: 'leit.s1' });
    await until(() => r.game.slide?.id === 'leit.s1');
    r.screens.settings(() => undefined);
    expect(r.root.querySelector('.nvp-settings-group')).not.toBeNull();
    const opt = action(r.root, 'option-leitura_calma');
    expect(opt.checked).toBe(false);
    opt.click();
    expect(r.profile.flags['leitura_calma']).toBe(true);
    click(r.root, 'back');
    await r.game.goto('leit.s2');
    await until(() => r.game.slide?.id === 'leit.s2');
    const el = r.game.view?.get('leit.s2/1')?.el as HTMLElement;
    expect(el.style.visibility).toBe('');
    // desligada de novo: no próximo slide o objeto some (a prova de que é a opção que decide)
    r.screens.settings(() => undefined);
    action(r.root, 'option-leitura_calma').click();
    expect(r.profile.flags['leitura_calma']).toBe(false);
    click(r.root, 'back');
    await r.game.goto('leit.s1');
    await until(() => r.game.slide?.id === 'leit.s1');
    await r.game.goto('leit.s2');
    await until(() => r.game.slide?.id === 'leit.s2');
    expect((r.game.view?.get('leit.s2/1')?.el as HTMLElement).style.visibility).toBe('hidden');
  });
});

describe('ritmo do Auto, ▶ discreto, teclado da apresentação e tela cheia', () => {
  it('o Auto PARA no `autoStop` (o toque continua) e segue no slide seguinte', async () => {
    const line = (t: string): NonNullable<Slide['line']> => ({ speaker: 'ana', runs: [{ text: t }] });
    const slides = [
      tapSlide('leit.s1', { layout: 'fala', line: line('Um.'), objects: [] }),
      tapSlide('leit.s2', { layout: 'fala', line: line('Dois.'), objects: [], autoStop: true }),
      tapSlide('leit.s3', { layout: 'fala', line: line('Três.'), objects: [] }),
    ];
    const { project, all } = projectWith(slides);
    const r = await rig(project, all, { autoDelayMs: 30, autoPerLetterMs: 0 });
    await r.game.start({ slide: 'leit.s1' });
    await until(() => r.game.slide?.id === 'leit.s1');
    r.vn.setAuto(true);
    await until(() => r.game.slide?.id === 'leit.s2');
    await until(() => r.vn.state().lineComplete === 'leit.s2');
    await new Promise((ok) => setTimeout(ok, 300));
    expect(r.game.slide?.id).toBe('leit.s2');
    expect(r.vn.state().auto).toBe(true);
    expect(r.vn.state().lastStop).toEqual({ slide: 'leit.s2', reason: 'momento de peso' });
    r.game.tap();
    await until(() => r.game.slide?.id === 'leit.s3');
  });

  it('o ▶ discreto aparece depois de `idleHintMs` num passo sem caixa e some no gesto', async () => {
    const slides = [tapSlide('leit.s1'), tapSlide('leit.s2')];
    const { project, all } = projectWith(slides, { idleHintMs: 60 });
    const r = await rig(project, all);
    await r.game.start({ slide: 'leit.s1' });
    await until(() => r.vn.state().lineComplete === 'leit.s1');
    expect(r.vn.state().idleHint).toBe(false);
    await until(() => r.vn.state().idleHint);
    expect(r.root.querySelector(`.${IDLE_HINT_CLASS}`)?.getAttribute('aria-hidden')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', bubbles: true }));
    expect(r.vn.state().idleHint).toBe(false);
  });

  it('sem `idleHintMs` nunca aparece; num slide com fala também não', async () => {
    const slides = [
      tapSlide('leit.s1', { layout: 'fala', line: { speaker: 'ana', runs: [{ text: 'Oi.' }] }, objects: [] }),
    ];
    const a = projectWith(slides, { idleHintMs: 30 });
    const r = await rig(a.project, a.all);
    await r.game.start({ slide: 'leit.s1' });
    await until(() => r.vn.state().lineComplete === 'leit.s1');
    await new Promise((ok) => setTimeout(ok, 120));
    expect(r.vn.state().idleHint).toBe(false);
  });

  it('apresentação comum: →/PageDown/espaço = clique, ←/PageUp voltam, Enter não avança', async () => {
    const pres = (id: string): Slide => ({
      id,
      hidden: false,
      background: { type: 'solid', color: '#FFFFFF' },
      objects: [rect(`${id}/1`)],
      advance: { onClick: true },
    });
    const slides = [pres('leit.s1'), pres('leit.s2'), pres('leit.s3'), pres('leit.s4')];
    const { project, all } = projectWith(slides, { kiosk: false });
    const r = await rig(project, all);
    await r.game.start({ slide: 'leit.s1' });
    await until(() => r.game.slide?.id === 'leit.s1');
    const key = (code: string): void =>
      void document.body.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
    await new Promise((ok) => setTimeout(ok, 50));
    key('Enter');
    await new Promise((ok) => setTimeout(ok, 150));
    expect(r.game.slide?.id).toBe('leit.s1');
    key('ArrowRight');
    await until(() => r.game.slide?.id === 'leit.s2');
    key('PageDown');
    await until(() => r.game.slide?.id === 'leit.s3');
    key('Space');
    await until(() => r.game.slide?.id === 'leit.s4');
    key('ArrowLeft');
    await until(() => r.game.slide?.id === 'leit.s3');
    key('PageUp');
    await until(() => r.game.slide?.id === 'leit.s2');
    // com o foco num controle da interface a tecla é DELE
    r.screens.settings(() => undefined);
    key('ArrowRight');
    await new Promise((ok) => setTimeout(ok, 150));
    expect(r.game.slide?.id).toBe('leit.s2');
  });

  it('tela cheia persistente: gravada ao entrar/sair; reaplicada no 1º clique depois de abrir', async () => {
    const el = document.documentElement as HTMLElement & { requestFullscreen?: unknown };
    let full: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
    const request = vi.fn(async () => {
      full = el;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    el.requestFullscreen = request;
    cleanups.push(() => {
      delete (document as unknown as Record<string, unknown>)['fullscreenEnabled'];
      delete (document as unknown as Record<string, unknown>)['fullscreenElement'];
      delete (el as unknown as Record<string, unknown>)['requestFullscreen'];
    });
    const prefs: PlayerProfile['prefs'] = { fullscreen: true };
    let persisted = 0;
    const fs = attachFullscreenPref(
      document,
      () => prefs,
      () => void persisted++,
    );
    expect(fs.restorePending()).toBe(true);
    window.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(1);
    expect(fs.restorePending()).toBe(false);
    // um 2º clique não pede de novo
    window.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(request).toHaveBeenCalledTimes(1);
    // o jogador saiu (Esc do navegador): grava desligada
    full = null;
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(prefs.fullscreen).toBe(true); // ainda não: fechar a aba também tira a tela cheia
    await new Promise((ok) => setTimeout(ok, FULLSCREEN_OFF_GRACE_MS + 50));
    expect('fullscreen' in prefs).toBe(false);
    expect(persisted).toBe(1);
    fs.dispose();
    // sem a preferência: nada espera gesto
    const none = attachFullscreenPref(
      document,
      () => ({}),
      () => undefined,
    );
    expect(none.restorePending()).toBe(false);
    none.dispose();
  });
});
