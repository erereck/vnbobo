// @vitest-environment happy-dom
/**
 * F8.06 — saves completos no PLAYER (F8_DESENHO §5.3), sobre um `Game` em memória com a fixture SINTÉTICA `vn` e as
 * telas reaproveitáveis (`screens.ts`) — a montagem da prévia do editor — mais a LIGAÇÃO `attachSaves` como o app a faz
 * (`saves/wire.ts`):
 * - páginas de 12 slots (24 slots = 2 páginas); saves antigos (1..9) carregam;
 * - sobrescrever e apagar SÓ com confirmação; o diálogo por teclado (foco inicial em "Voltar", Tab preso nos dois
 *   botões, Esc cancela, o foco volta ao controle de origem); Voltar do Android fecha só o diálogo;
 * - a miniatura do momento no slot (a variante pequena, pela ligação); a revisita desabilita o Salvar;
 * - gravação/carga rápidas por F5/F9 e pelo menu rápido; o histórico reconstruído depois de carregar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerProfile, Project, SaveData, Slide } from '@vnbobo/format';
import {
  createAudioEngine,
  createGame,
  createMemoryBackend,
  createSaveStore,
  resolvingSlideSource,
  type Game,
  type ResolvingSlideSource,
  type SaveStore,
  type SlideSource,
} from '@vnbobo/runtime';
import { createStage } from '@vnbobo/render';
import { PlayerScreens, UiLayer, VnLayer, type SubScreen } from '../src/screens.ts';
import { thumbUrl } from '../src/assets.ts';
import { attachSaves, savesWiring, type SavesAttachment } from '../src/saves/wire.ts';
import { SLOTS_PER_PAGE, slotList } from '../src/saves/slots.ts';
import { click, fakeAudioContext, until } from './support/boot.ts';
import { vnProject, vnSection } from './support/vn.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

interface Harness {
  root: HTMLElement;
  game: Game;
  storage: SaveStore;
  screens: PlayerScreens;
  vn: VnLayer;
  saves: SavesAttachment;
  sub(): SubScreen | null;
  loaded: SaveData[];
}

const $ = (root: HTMLElement, action: string): HTMLButtonElement | null =>
  root.querySelector<HTMLButtonElement>(`[data-nv-action="${action}"]`);

async function harness(over: (p: Project) => void = () => undefined): Promise<Harness> {
  const project: Project = vnProject();
  over(project);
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
  const loaded: SaveData[] = [];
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
    floatingGeometry: () => ({ viewportW: 960, viewportH: 540, scale: 1, offsetX: 0, offsetY: 0, size: 44, margin: 6 }),
    pauseSpot: () => null,
    scale: () => 1,
    refit: () => undefined,
    armHistory: () => undefined,
    toast: (t) => ui.toast(t),
    note: () => undefined,
  });
  const source: ResolvingSlideSource = resolvingSlideSource(inner, project);
  game = createGame({
    project,
    slides: source,
    stage,
    assets: { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' },
    storage,
    audio,
    profile,
    skipTransitions: true,
    canSkip: (id, info) => vn.canSkip(id, info),
  });
  game.on((e) => vn.onEvent(e));
  // o que o app faz ao carregar (startGame): sessão nova do leitor, começa do save e reconstrói o histórico
  const loadSave = async (save: SaveData): Promise<void> => {
    loaded.push(save);
    ui.clear();
    vn.reset();
    await game?.start({ save });
    await saves.afterLoad(save);
  };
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
    loadSave,
    persistProfile: () => void storage.saveProfile(profile),
    applyVolumes: () => undefined,
  });
  const manifest = {
    thumbs: {
      b0bddbff73a4d537: { file: 'media/thumbs/b0bddbff73a4d537-12345678.webp', mime: 'image/webp', bytes: 900 },
    },
  };
  const saves = attachSaves({
    doc: document,
    project,
    game: () => game,
    storage,
    loadSave,
    thumbUrl: (a) => thumbUrl(manifest, 'https://jogo.test/game/', a),
    resolved: (id) => source.resolved(id),
    backlog: () => vn.backlog,
    toast: (t) => ui.toast(t),
  });
  cleanups.push(() => {
    saves.dispose();
    vn.destroy();
    game?.destroy();
    ui.destroy();
    stage.destroy();
  });
  await storage.ready?.();
  await game.start({ slide: 'cena.s1' });
  await until(() => game?.slide?.id === 'cena.s1');
  return { root, game, storage, screens, vn, saves, sub: () => sub, loaded };
}

const key = (code: string, k = code): void => {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { code, key: k, bubbles: true, cancelable: true }),
  );
};

describe('páginas de slots', () => {
  it('slotList: manuais (até 99) e, no Carregar, o rápido e os automáticos', () => {
    expect(slotList(24, 'save', ['quick', 'auto:cena'])).toHaveLength(24);
    expect(slotList(3, 'load', ['quick', 'auto:cena', '2', '9', '12'])).toEqual([
      '1',
      '2',
      '3',
      '9',
      '12',
      'quick',
      'auto:cena',
    ]);
    expect(slotList(0, 'save', [])).toEqual(['1', '2', '3']);
    expect(slotList(500, 'save', [])).toHaveLength(99);
  });

  it('24 slots em 2 páginas de 12; Próxima/Anterior; o foco fica no controle de página', async () => {
    const h = await harness((p) => (p.player.saveSlots = 24));
    h.game.pause();
    void h.screens.slots('save', () => undefined);
    await until(() => $(h.root, 'slot-1') !== null);
    expect(SLOTS_PER_PAGE).toBe(12);
    expect(h.root.querySelectorAll('[data-nv-action^="slot-"]')).toHaveLength(12);
    expect(h.root.querySelector('.nvp-page')?.textContent).toBe('Página 1 de 2');
    expect($(h.root, 'page-prev')?.disabled).toBe(true);
    click(h.root, 'page-next');
    await until(() => $(h.root, 'slot-13') !== null);
    expect($(h.root, 'slot-24')).not.toBeNull();
    expect($(h.root, 'slot-1')).toBeNull();
    expect(document.activeElement).toBe($(h.root, 'page-prev'));
    // gravar no slot 20 (vazio: sem confirmação)
    click(h.root, 'slot-20');
    await until(() => h.storage.indexed?.()?.some((i) => i.slot === '20') === true);
  });

  it('saves antigos (slots 1..9 de antes da F8) aparecem e carregam', async () => {
    const h = await harness();
    await h.game.goto('cena.s3');
    await until(() => h.game.slide?.id === 'cena.s3');
    const old = await h.game.save('9');
    // um save "de antes": sem miniatura nem passagem
    const legacy = { ...old } as SaveData & { thumb?: string; passage?: unknown };
    delete legacy.thumb;
    delete legacy.passage;
    await h.storage.write(legacy);
    await h.game.goto('cena.s5');
    await until(() => h.game.slide?.id === 'cena.s5');
    h.game.pause();
    void h.screens.slots('load', () => undefined);
    await until(() => $(h.root, 'slot-9') !== null);
    click(h.root, 'slot-9');
    await until(() => h.game.slide?.id === 'cena.s3');
  });
});

describe('sobrescrever e apagar só com confirmação (diálogo por teclado)', () => {
  it('sobrescrever: foco em Voltar, Tab preso, Esc cancela e o foco volta; Substituir grava', async () => {
    const h = await harness();
    const first = await h.game.save('1');
    h.game.pause();
    void h.screens.slots('save', () => undefined);
    await until(() => $(h.root, 'slot-1') !== null);
    $(h.root, 'slot-1')?.focus();
    click(h.root, 'slot-1');
    await until(() => $(h.root, 'confirm-cancel') !== null);
    const dlg = h.root.querySelector('.nvp-confirm') as HTMLElement;
    expect(dlg.getAttribute('role')).toBe('alertdialog');
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe($(h.root, 'confirm-cancel'));
    key('Tab');
    expect(document.activeElement).toBe($(h.root, 'confirm-ok'));
    key('Tab');
    expect(document.activeElement).toBe($(h.root, 'confirm-cancel'));
    key('Escape');
    await until(() => $(h.root, 'confirm-cancel') === null);
    expect(document.activeElement).toBe($(h.root, 'slot-1'));
    // nada foi gravado; a tela continua aberta
    expect((await h.storage.read('1'))?.timestamp).toBe(first.timestamp);
    expect(h.sub()).not.toBeNull();
    // agora confirma
    await new Promise((r) => setTimeout(r, 5));
    click(h.root, 'slot-1');
    await until(() => $(h.root, 'confirm-ok') !== null);
    click(h.root, 'confirm-ok');
    await until(() => h.sub() === null);
    expect((await h.storage.read('1'))?.timestamp).not.toBe(first.timestamp);
  });

  it('apagar: Voltar desiste; Apagar tira o save, o índice e o hasSave(); o foco volta ao slot', async () => {
    const h = await harness();
    await h.game.save('2');
    h.game.pause();
    void h.screens.slots('load', () => undefined);
    await until(() => $(h.root, 'delete-2') !== null);
    $(h.root, 'delete-2')?.focus();
    click(h.root, 'delete-2');
    await until(() => $(h.root, 'confirm-cancel') !== null);
    click(h.root, 'confirm-cancel');
    await until(() => $(h.root, 'confirm-cancel') === null);
    expect(document.activeElement).toBe($(h.root, 'delete-2'));
    expect(await h.storage.read('2')).not.toBeNull();
    click(h.root, 'delete-2');
    await until(() => $(h.root, 'confirm-ok') !== null);
    click(h.root, 'confirm-ok');
    await until(() => $(h.root, 'delete-2') === null && $(h.root, 'slot-2') !== null);
    expect(await h.storage.read('2')).toBeNull();
    expect(h.storage.indexed?.()?.some((i) => i.slot === '2')).toBe(false);
    // no Carregar o slot vazio fica desabilitado: o foco vai ao Voltar
    expect(document.activeElement).toBe($(h.root, 'back'));
  });

  it('Voltar do Android com o diálogo aberto fecha só o diálogo', async () => {
    const h = await harness();
    await h.game.save('1');
    h.game.pause();
    void h.screens.slots('load', () => undefined);
    await until(() => $(h.root, 'delete-1') !== null);
    click(h.root, 'delete-1');
    await until(() => $(h.root, 'confirm-cancel') !== null);
    h.sub()?.back();
    await until(() => $(h.root, 'confirm-cancel') === null && $(h.root, 'delete-1') !== null);
    expect(await h.storage.read('1')).not.toBeNull();
  });
});

describe('miniatura e revisita', () => {
  it('o slot mostra a variante pequena da imagem do momento (BuildManifest.thumbs)', async () => {
    const h = await harness();
    const save = await h.game.save('1');
    await h.storage.write({ ...save, thumb: 'b0bddbff73a4d537' });
    h.game.pause();
    void h.screens.slots('load', () => undefined);
    await until(() => $(h.root, 'slot-1') !== null);
    const img = h.root.querySelector<HTMLImageElement>('.nvp-slot-thumb');
    expect(img?.getAttribute('src')).toBe('https://jogo.test/game/media/thumbs/b0bddbff73a4d537-12345678.webp');
    expect(img?.getAttribute('alt')).toBe('');
  });

  it('save com miniatura sem variante no manifesto = slot sem miniatura', async () => {
    const h = await harness();
    const s = await h.game.save('1');
    await h.storage.write({ ...s, thumb: 'fffffffffffffff0' });
    h.game.pause();
    void h.screens.slots('load', () => undefined);
    await until(() => $(h.root, 'slot-1') !== null);
    expect(h.root.querySelector('.nvp-slot-thumb')).toBeNull();
  });

  it('revisita: o Salvar fica desabilitado com aviso; a gravação rápida não grava', async () => {
    const h = await harness();
    (h.game as { replayState?: () => { active: boolean } }).replayState = () => ({ active: true });
    h.game.pause();
    void h.screens.slots('save', () => undefined);
    await until(() => $(h.root, 'slot-1') !== null);
    expect($(h.root, 'slot-1')?.disabled).toBe(true);
    expect(h.root.textContent).toMatch(/Revisita/);
    h.sub()?.close();
    h.game.resume();
    expect(await savesWiring(document)?.quickSave()).toBe(false);
    expect(await h.storage.read('quick')).toBeNull();
  });
});

describe('gravação e carga rápidas', () => {
  it('F5 grava no slot quick; F9 carrega (slide e variáveis); a tecla não chega ao navegador', async () => {
    const h = await harness();
    await h.game.goto('cena.s3');
    await until(() => h.game.slide?.id === 'cena.s3');
    const ev = new KeyboardEvent('keydown', { code: 'F5', key: 'F5', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    await until(() => h.storage.indexed?.()?.some((i) => i.slot === 'quick') === true);
    expect((await h.storage.read('quick'))?.slideId).toBe('cena.s3');
    await h.game.goto('cena.s8');
    await until(() => h.game.slide?.id === 'cena.s8');
    key('F9');
    await until(() => h.game.slide?.id === 'cena.s3');
    expect(h.loaded.at(-1)?.slotId).toBe('quick');
  });

  it('pausado (ou num campo de texto) F5 não age nem é impedido', async () => {
    const h = await harness();
    h.game.pause();
    const ev = new KeyboardEvent('keydown', { code: 'F5', key: 'F5', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    h.game.resume();
    const input = document.createElement('input');
    document.body.appendChild(input);
    const ev2 = new KeyboardEvent('keydown', { code: 'F5', key: 'F5', bubbles: true, cancelable: true });
    input.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(false);
    expect(await h.storage.read('quick')).toBeNull();
  });

  it('menu rápido: "Gravar rápido" e "Carregar rápido" (desabilitado sem gravação rápida)', async () => {
    const h = await harness();
    click(h.root, 'quick-menu');
    await until(() => $(h.root, 'quick-save') !== null);
    expect($(h.root, 'quick-load')?.disabled).toBe(true);
    click(h.root, 'quick-save');
    await until(() => h.storage.indexed?.()?.some((i) => i.slot === 'quick') === true);
    click(h.root, 'quick-menu');
    await until(() => $(h.root, 'quick-load') !== null);
    expect($(h.root, 'quick-load')?.disabled).toBe(false);
  });
});

describe('histórico depois de carregar', () => {
  it('as falas anteriores do save entram antes da fala do slide carregado', async () => {
    const h = await harness();
    for (const id of ['cena.s2', 'cena.s3', 'cena.s5']) {
      await h.game.goto(id);
      await until(() => h.game.slide?.id === id);
    }
    const save = await h.game.save('1');
    expect(save.history.slice(-4)).toEqual(['cena.s1', 'cena.s2', 'cena.s3', 'cena.s5']);
    // outra sessão: carregar do zero
    h.vn.reset();
    await h.game.goto('cena.s10');
    await until(() => h.game.slide?.id === 'cena.s10');
    await h.screens.loadSlot('1');
    await until(() => h.vn.state().backlog.entries.length >= 4);
    const texts = h.vn.state().backlog.entries.map((e) => e.text);
    expect(texts).toEqual(['Oi, Beto!', 'Oi, Ana.', 'Que bom te ver!', 'Você andou!']);
    expect(h.vn.state().backlog.entries[0]).toMatchObject({ name: 'Ana' });
  });
});
