// @vitest-environment happy-dom
/**
 * F5 (P02) — telas REAPROVEITÁVEIS (pedido E12 (5)): `src/screens.ts` é um ponto de entrada SEM o boot do app — não
 * importa o `app.ts` (nem pelo caminho) — e monta, sobre QUALQUER `Game` (aqui: fonte em memória com
 * `resolvingSlideSource`, saves em memória, como a prévia do editor), a pausa nativa, os slots (salvar → carregar), as
 * Configurações (com as preferências de VN), o cartão de desafio e a camada de VN (menu rápido, histórico).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayerProfile, Project, SaveData, Slide } from '@vnbobo/format';
import {
  createAudioEngine,
  createGame,
  createMemoryBackend,
  createSaveStore,
  resolvingSlideSource,
  type Game,
  type SlideSource,
} from '@vnbobo/runtime';
import { createStage } from '@vnbobo/render';
import { PlayerScreens, UiLayer, VnLayer, type SubScreen } from '../src/screens.ts';
import { click, fakeAudioContext, until } from './support/boot.ts';
import { vnProject, vnSection } from './support/vn.ts';

const SRC = resolve(import.meta.dirname, '..', 'src');
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
  document.body.innerHTML = '';
});

/** Os módulos que `screens.ts` alcança (imports relativos, em profundidade). */
function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const text = readFileSync(resolve(SRC, file), 'utf8');
  for (const m of text.matchAll(/from '\.\/([\w.-]+\.ts)'/g)) reach(m[1] as string, seen);
  return seen;
}

describe('ponto de entrada sem o boot', () => {
  it('screens.ts não alcança o app (nem o boot, nem o main) — só telas, controles e a camada de VN', () => {
    const files = reach('screens.ts');
    expect(files.has('app.ts')).toBe(false);
    expect(files.has('index.ts')).toBe(false);
    expect(files.has('main.ts')).toBe(false);
    expect([...files].sort()).toEqual(
      expect.arrayContaining([
        'screens.ts',
        'ui.ts',
        'controls.ts',
        'savecode.ts',
        'vn.ts',
        'backlog.ts',
        'quickmenu.ts',
      ]),
    );
  });

  it('pausa, slots (salvar → carregar), Configurações com as de VN, cartão e a camada de VN sobre um Game em memória', async () => {
    const project: Project = vnProject();
    const slides = new Map<string, Slide>(vnSection().slides.map((s) => [s.id, s]));
    const inner: SlideSource = {
      get: async (id) => {
        const s = slides.get(id);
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
    const audio = createAudioEngine({ context: fakeAudioContext });
    let game: Game | null = null;
    let sub: SubScreen | null = null;
    let loaded: SaveData | null = null;
    const vn = new VnLayer({
      root,
      stage,
      project,
      ui,
      game: () => game,
      prefs: () => profile.prefs,
      persistProfile: () => void storage.saveProfile(profile),
      inGame: () => true,
      overlayOpen: () => sub !== null,
      portrait: () => false,
      floatingGeometry: () => ({
        viewportW: 960,
        viewportH: 540,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        size: 44,
        margin: 6,
      }),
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
      ui: { challenge: (card, signal) => screens.challenge(card, signal) },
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
      loadSave: async (save) => {
        loaded = save;
        await game?.start({ save });
      },
      persistProfile: () => void storage.saveProfile(profile),
      applyVolumes: () => undefined,
      settingsExtras: (sc) => ({ before: [], after: sc.vnSettings(vn) }),
    });
    cleanups.push(() => {
      vn.destroy();
      game?.destroy();
      ui.destroy();
      stage.destroy();
    });
    await game.start({ slide: 'cena.s2' });
    await until(() => game?.slide?.id === 'cena.s2');
    // camada de VN: o histórico já tem a fala (F5, com o nome do personagem)
    expect(vn.state().backlog.entries.at(-1)).toMatchObject({ name: 'Beto', text: 'Oi, Ana.' });
    // pausa nativa → Salvar → slot 1
    game.pause();
    const pause = screens.nativePause();
    click(root, 'save');
    await until(() => root.querySelector('[data-nv-action="slot-1"]') !== null);
    click(root, 'slot-1');
    // o slot gravou: a pausa volta à vista (o "Voltar" dos slots abertos da pausa)
    await until(() => pause.el.style.display === '');
    expect((await storage.list()).some((i) => i.slot === '1')).toBe(true);
    pause.close();
    game.resume();
    // Configurações: as de sempre + o tamanho do texto da fala, a velocidade do Auto e o "pular tudo"
    screens.settings(() => undefined);
    for (const id of ['story-mode', 'volume-music', 'text-speed', 'text-size', 'auto-speed', 'skip-unread'])
      expect(root.querySelector(`[data-nv-action="${id}"]`)).not.toBeNull();
    const size = root.querySelector('[data-nv-action="text-size"]') as HTMLSelectElement;
    size.value = '2';
    size.dispatchEvent(new Event('change'));
    expect(profile.prefs.textScale).toBe(1.5);
    click(root, 'back');
    // carregar o slot 1
    await game.goto('cena.s5');
    await screens.loadSlot('1');
    expect(loaded).not.toBeNull();
    await until(() => game?.slide?.id === 'cena.s2');
    // cartão de desafio
    const card = screens.challenge({ title: 'Desafio' });
    click(root, 'win');
    expect(await card).toBe('win');
  });
});
