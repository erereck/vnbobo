// @vitest-environment happy-dom
/**
 * F8.15 — avisos de conteúdo por capítulo (`src/warnings/warnings.ts`, F8_DESENHO §5.6), com o módulo MONTADO AQUI
 * como o app vai ligar (pedido 1 da F8.15 no CONTRACT do player): eventos do jogo falsos (`slide`, `halt`), perfil em
 * memória. Capítulos SINTÉTICOS `cap1`/`cap2`/`cap3`.
 */
import { emptyPlayerProfile, type PlayerProfile, type Project } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { boot, destroyApps, until } from './support/boot.ts';
import { filesFor, synthChapter } from './support/vn.ts';
import {
  WARNING_ACTIONS,
  attachContentWarnings,
  contentWarningsOn,
  markWarningSeen,
  setContentWarnings,
  warningPending,
  type ContentWarnings,
  type WarningGame,
} from '../src/warnings/warnings.ts';

const AVISO = 'Este capítulo tem ventania e sustos.';

function project(): Pick<Project, 'chapters'> {
  const ch = (id: string, slides: string[], contentWarning?: string): Project['chapters'][number] => ({
    id,
    title: id,
    start: slides[0]!,
    sections: [{ id: 'main', title: 'Principal', file: `chapters/${id}/main.json`, slides }],
    ...(contentWarning ? { contentWarning } : {}),
  });
  return {
    chapters: [
      ch('cap1', ['cap1.s1', 'cap1.s2']),
      ch('cap2', ['cap2.s1', 'cap2.s2'], AVISO),
      ch('cap3', ['cap3.s1'], 'Outro aviso.'),
    ],
  };
}

interface Mounted {
  w: ContentWarnings;
  layer: HTMLElement;
  profile: PlayerProfile;
  persisted: number;
  notes: string[];
  game: FakeGame;
}

/** Jogo falso: conta pausas/retomadas e emite o evento `pause` como o runtime (síncrono). */
interface FakeGame extends WarningGame {
  paused: boolean;
  pauses: number;
  resumes: number;
}
function fakeGame(emit: (open: boolean) => void): FakeGame {
  const g: FakeGame = {
    paused: false,
    pauses: 0,
    resumes: 0,
    pause() {
      if (g.paused) return;
      g.paused = true;
      g.pauses++;
      emit(true);
    },
    resume() {
      if (!g.paused) return;
      g.paused = false;
      g.resumes++;
      emit(false);
    },
  };
  return g;
}

const mounted: ContentWarnings[] = [];
afterEach(() => {
  for (const w of mounted.splice(0)) w.dispose();
  destroyApps();
  document.body.innerHTML = '';
});

function mount(profile = emptyPlayerProfile('sintetico')): Mounted {
  const layer = document.createElement('div');
  document.body.appendChild(layer);
  const p = project();
  const m: Mounted = {
    w: null as unknown as ContentWarnings,
    layer,
    profile,
    persisted: 0,
    notes: [],
    game: fakeGame((open) => m.w.onGameEvent({ type: 'pause', open })),
  };
  m.w = attachContentWarnings({
    doc: document,
    game: () => m.game,
    layer,
    project: () => p,
    profile: () => m.profile,
    persistProfile: () => m.persisted++,
    note: (_l, msg) => m.notes.push(msg),
  });
  mounted.push(m.w);
  return m;
}

const dialog = (layer: HTMLElement): HTMLElement | null => layer.querySelector('[role="dialog"]');
const act = (layer: HTMLElement, a: string): void =>
  (layer.querySelector(`[data-nv-action="${a}"]`) as HTMLButtonElement).click();

describe('regras puras', () => {
  it('preferência ausente = ligada; visto não aparece; sem texto não aparece', () => {
    const prof = emptyPlayerProfile('sintetico');
    expect(contentWarningsOn(prof.prefs)).toBe(true);
    expect(warningPending({ id: 'cap2', contentWarning: AVISO }, prof)).toBe(true);
    expect(warningPending({ id: 'cap1' }, prof)).toBe(false);
    markWarningSeen(prof, 'cap2');
    markWarningSeen(prof, 'cap2');
    expect(prof.warningsSeen).toEqual(['cap2']);
    expect(warningPending({ id: 'cap2', contentWarning: AVISO }, prof)).toBe(false);
    setContentWarnings(prof, false);
    expect(warningPending({ id: 'cap3', contentWarning: 'x' }, prof)).toBe(false);
  });
});

describe('caixa do aviso', () => {
  it('aparece 1× na 1ª entrada do capítulo, role="dialog" modal com o foco no Continuar; capítulo sem aviso = nada', () => {
    const m = mount();
    m.w.onGameEvent({ type: 'slide', slide: 'cap1.s1' });
    m.w.onGameEvent({ type: 'slide', slide: 'cap1.s2' });
    expect(dialog(m.layer)).toBeNull();
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    const d = dialog(m.layer)!;
    expect(d).not.toBeNull();
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent).toBe('Aviso de conteúdo');
    expect(document.getElementById(d.getAttribute('aria-describedby')!)?.textContent).toBe(AVISO);
    expect(document.activeElement?.getAttribute('data-nv-action')).toBe(WARNING_ACTIONS.continue);
    // outros slides do mesmo capítulo com a caixa aberta: continua UMA
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s2' });
    expect(m.layer.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    act(m.layer, WARNING_ACTIONS.continue);
    expect(dialog(m.layer)).toBeNull();
    expect(m.profile.warningsSeen).toEqual(['cap2']);
    expect(m.persisted).toBe(1);
    // revisita / nova entrada no mesmo capítulo: não reaparece
    m.w.onGameEvent({ type: 'slide', slide: 'cap1.s1' });
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    expect(dialog(m.layer)).toBeNull();
    expect(m.w.shownCount).toBe(1);
  });

  it('o visto vale para outro jogo com o mesmo perfil (revisita depois de visto)', () => {
    const prof = emptyPlayerProfile('sintetico');
    const a = mount(prof);
    a.w.onGameEvent({ type: 'slide', slide: 'cap2.s2' });
    act(a.layer, WARNING_ACTIONS.continue);
    const b = mount(prof);
    b.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    expect(dialog(b.layer)).toBeNull();
  });

  it('"Não mostrar avisos" desliga a preferência e nenhum outro aparece', () => {
    const m = mount();
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    act(m.layer, WARNING_ACTIONS.disable);
    expect(m.profile.prefs.contentWarnings).toBe(false);
    m.w.onGameEvent({ type: 'slide', slide: 'cap3.s1' });
    expect(dialog(m.layer)).toBeNull();
    expect(m.profile.warningsSeen).toEqual(['cap2']);
  });

  it('desligado nas Configurações: nunca aparece', () => {
    const prof = emptyPlayerProfile('sintetico');
    prof.prefs = { ...prof.prefs, contentWarnings: false };
    const m = mount(prof);
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    expect(dialog(m.layer)).toBeNull();
  });

  it('teclado: Esc = Continuar; Tab fica na caixa; nenhum keydown chega ao jogo', () => {
    const m = mount();
    let reached = 0;
    window.addEventListener('keydown', () => reached++);
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    const tab = (shift = false): void => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true }),
      );
    };
    tab();
    expect(document.activeElement?.getAttribute('data-nv-action')).toBe(WARNING_ACTIONS.disable);
    tab();
    expect(document.activeElement?.getAttribute('data-nv-action')).toBe(WARNING_ACTIONS.continue);
    tab(true);
    expect(document.activeElement?.getAttribute('data-nv-action')).toBe(WARNING_ACTIONS.disable);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog(m.layer)).toBeNull();
    expect(m.profile.warningsSeen).toEqual(['cap2']);
    expect(reached).toBe(0);
    // fechada: o teclado volta ao jogo
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(reached).toBe(1);
  });

  it('o toque na caixa não chega ao palco', () => {
    const m = mount();
    let reached = 0;
    m.layer.addEventListener('pointerdown', () => reached++);
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    dialog(m.layer)!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(reached).toBe(0);
  });

  it('saída para o título com a caixa aberta: fecha SEM marcar como visto (aparece de novo depois)', () => {
    const m = mount();
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    m.w.onGameEvent({ type: 'halt' });
    expect(dialog(m.layer)).toBeNull();
    expect(m.profile.warningsSeen ?? []).toEqual([]);
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    expect(dialog(m.layer)).not.toBeNull();
    expect(m.w.shownCount).toBe(2);
  });

  it('dispose: tira a caixa e o ouvinte de teclado', () => {
    const m = mount();
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    m.w.dispose();
    expect(dialog(m.layer)).toBeNull();
    let reached = 0;
    window.addEventListener('keydown', () => reached++);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(reached).toBe(1);
  });
});

describe('a caixa SEGURA o jogo (correção final da F8.15)', () => {
  it('abre = pausa; Continuar/Esc/"Não mostrar avisos" = retoma; pausa que já estava aberta não é dela', async () => {
    const m = mount();
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    expect(m.w.open).toBe(true);
    expect(m.game.paused).toBe(true);
    expect(m.w.holding).toBe(true);
    (m.layer.querySelector(`[data-nv-action="${WARNING_ACTIONS.continue}"]`) as HTMLElement).click();
    expect(m.game.paused).toBe(false);
    expect([m.game.pauses, m.game.resumes]).toEqual([1, 1]);
    // Esc
    m.w.onGameEvent({ type: 'slide', slide: 'cap3.s1' });
    expect(m.game.paused).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(m.game.paused).toBe(false);
    // "Não mostrar avisos" com a pausa do jogador JÁ aberta: a caixa não a fecha
    const m2 = mount();
    m2.game.pause();
    m2.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    expect(m2.w.holding).toBe(false);
    (m2.layer.querySelector(`[data-nv-action="${WARNING_ACTIONS.disable}"]`) as HTMLElement).click();
    expect(m2.game.paused).toBe(true);
    expect(m2.game.resumes).toBe(0);
  });

  it('pausa fechada por fora com a caixa aberta (Voltar do Android) = pausa de novo; halt não retoma', async () => {
    const m = mount();
    m.w.onGameEvent({ type: 'slide', slide: 'cap2.s1' });
    m.game.resume();
    await Promise.resolve();
    expect(m.game.paused).toBe(true);
    expect(m.game.pauses).toBe(2);
    m.w.onGameEvent({ type: 'halt' });
    expect(m.w.open).toBe(false);
    expect(m.game.resumes).toBe(1);
    // o foco volta ao Continuar quando a tela da pausa (por baixo) o pega
    const m2 = mount();
    const outro = document.createElement('button');
    document.body.appendChild(outro);
    m2.w.onGameEvent({ type: 'slide', slide: 'cap3.s1' });
    outro.focus();
    m2.w.onGameEvent({ type: 'pause', open: true });
    expect(document.activeElement?.getAttribute('data-nv-action')).toBe(WARNING_ACTIONS.continue);
  });

  /** O player DE VERDADE (happy-dom) com o módulo ligado como no pedido 1 e o 1º slide do capítulo com tempo. */
  async function rig(timed: boolean): Promise<{
    first: string;
    second: string;
    w: ContentWarnings;
    game: { slide: { id: string } | null; paused: boolean };
    vn: { setAuto(on: boolean): void };
    root: HTMLElement;
    profile: PlayerProfile;
  }> {
    const s = synthChapter({ lines: 4 });
    s.project.chapters[0]!.contentWarning = AVISO;
    const first = s.section.slides.find((x) => x.id === s.lineIds[0])!;
    if (timed) first.advance = { ...(first.advance ?? {}), afterMs: 150 } as typeof first.advance;
    const files = filesFor(s.project, { [s.project.chapters[0]!.sections[0]!.file]: s.section });
    const b = await boot(`?slide=${s.lineIds[0]}&seed=f815hold`, { files, tap: false });
    type AppInside = {
      ui: { el: HTMLElement };
      project: Project;
      profile: PlayerProfile;
      persistProfile(): void;
      cleanups: (() => void)[];
      game: WarningGame & { slide: { id: string } | null; on(l: (e: never) => void): () => void };
      vn: { setAuto(on: boolean): void };
      hooks: { tapToPlay?: () => Promise<void> };
    };
    const app = b.app as unknown as AppInside & { contentWarnings: ContentWarnings | null };
    // plantão (fechamento da 2b): o app já liga o módulo (pedido 1) — usa o dele; sem a ligação, monta como antes
    const w =
      app.contentWarnings ??
      attachContentWarnings({
        doc: document,
        game: () => app.game,
        layer: app.ui.el,
        project: () => app.project,
        profile: () => app.profile,
        persistProfile: () => app.persistProfile(),
      });
    if (!app.contentWarnings) {
      app.cleanups.push(() => w.dispose());
      app.game.on((e) => w.onGameEvent(e));
    }
    await app.hooks.tapToPlay?.();
    await until(() => w.open, 3000);
    return {
      first: s.lineIds[0]!,
      second: s.lineIds[1]!,
      w,
      game: app.game,
      vn: app.vn,
      root: b.root,
      profile: app.profile,
    };
  }

  it('slide com tempo: com a caixa aberta o jogo NÃO anda; depois do Continuar anda', async () => {
    const r = await rig(true);
    await new Promise((ok) => setTimeout(ok, 2000));
    expect(r.game.slide?.id).toBe(r.first);
    expect(r.w.open).toBe(true);
    expect(r.game.paused).toBe(true);
    const box = r.root.querySelector<HTMLElement>('[role="dialog"][data-nv-warning]');
    expect(box).not.toBeNull();
    // a caixa é a ÚLTIMA tela da camada (por cima da pausa do player) e o foco está no Continuar
    const screens = [...r.root.querySelectorAll('.nvp-screen')];
    expect(screens.at(-1)).toBe(box);
    expect(document.activeElement?.getAttribute('data-nv-action')).toBe(WARNING_ACTIONS.continue);
    (r.root.querySelector(`[data-nv-action="${WARNING_ACTIONS.continue}"]`) as HTMLElement).click();
    expect(r.game.paused).toBe(false);
    await until(() => r.game.slide?.id === r.second, 3000);
    // a pausa do player (por baixo) fechou junto
    expect(r.root.classList.contains('nvp-paused')).toBe(false);
    expect(r.root.querySelector('.nvp-screen')).toBeNull();
  }, 15_000);

  it('Auto ligado: não avança com a caixa aberta; avança depois do Esc', async () => {
    const r = await rig(false);
    // Auto rápido (Configurações): sem a caixa, avançaria em ~30 ms depois da fala
    r.profile.prefs = { ...r.profile.prefs, autoDelayMs: 30, autoPerLetterMs: 0 };
    r.vn.setAuto(true);
    await new Promise((ok) => setTimeout(ok, 1500));
    expect(r.game.slide?.id).toBe(r.first);
    expect(r.w.open).toBe(true);
    expect(r.game.paused).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(r.w.open).toBe(false);
    await until(() => r.game.slide?.id === r.second, 3000);
  }, 15_000);
});
