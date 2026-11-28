// @vitest-environment happy-dom
/**
 * Depois da F8 (PE41) — a lista nativa de Capítulos (`chapters/chapters.ts`) sem o Edge: com partida gravada e a
 * revisita ligada, o "Revisitar" fica ligado SÓ para capítulo em `profile.completedChapters`; liberado e não concluído
 * (o capítulo em andamento) = desligado, com a nota `REPLAY_LOCKED_NOTE`; sem partida, o "Começar" de sempre. PE40: a
 * partida e o Continuar do capítulo usam o filtro `continueAccept` (um save numa tela de menu não conta).
 * Hospedeiro FALSO; capítulos SINTÉTICOS (c1 concluído, c2 não, c3 bloqueado).
 */
import { emptyPlayerProfile, type Chapter, type PlayerProfile, type Project, type SaveData } from '@vnbobo/format';
import type { SaveSlotInfo, SaveStore } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { canReplayChapter, REPLAY_LOCKED_NOTE, showChapters, type ChaptersHost } from '../src/chapters/chapters.ts';
import type { StartFrom } from '../src/title/title.ts';
import { UiLayer } from '../src/ui.ts';

const chapters: Chapter[] = [
  { id: 'c1', title: 'Um', start: 'c1.s1', sections: [{ id: 'm', title: 'M', file: 'x', slides: ['c1.s1'] }] },
  { id: 'c2', title: 'Dois', start: 'c2.s1', sections: [{ id: 'm', title: 'M', file: 'x', slides: ['c2.s1'] }] },
  { id: 'c3', title: 'Três', start: 'c3.s1', sections: [], unlockWhen: 'false' },
] as Chapter[];

const menu = {
  id: 'menu',
  title: 'Menu',
  start: 'menu.s1',
  kind: 'launcher',
  sections: [{ id: 'm', title: 'M', file: 'y', slides: ['menu.s1', 'menu.s2'] }],
} as Chapter;

function host(opts: { saves: SaveData[]; completed?: string[]; project?: boolean }): {
  host: ChaptersHost;
  started: StartFrom[];
  accepts: number;
} {
  const started: StartFrom[] = [];
  const ui = new UiLayer(document.body);
  const out = { accepts: 0 };
  const storage = {
    latest: (o?: { chapter?: string; accept?: (i: SaveSlotInfo) => boolean }) => {
      if (o?.accept) out.accepts++;
      const list = opts.saves
        .filter((s) => !o?.chapter || s.chapterId === o.chapter)
        .filter((s) => !o?.accept || o.accept(s as unknown as SaveSlotInfo));
      return Promise.resolve(list[0] ?? null);
    },
  } as unknown as SaveStore;
  const profile: PlayerProfile = { ...emptyPlayerProfile('sintetico'), completedChapters: opts.completed ?? [] };
  const project = { titleSlide: 'menu.s1', chapters: [menu, ...chapters] } as unknown as Project;
  const h: ChaptersHost = {
    doc: document,
    ui: () => ui,
    storage: () => storage,
    profile: () => profile,
    enterChaptersScreen: () => undefined,
    clearScreens: () => undefined,
    armHistory: () => undefined,
    storyChapters: () => chapters,
    offlineContext: () => null,
    offlineRow: () => document.createElement('div'),
    startGame: (from) => {
      started.push(from);
      return Promise.resolve();
    },
    leaveChapters: () => undefined,
    canReplay: () => true,
  };
  if (opts.project !== false) h.project = () => project;
  return {
    host: h,
    started,
    get accepts() {
      return out.accepts;
    },
  };
}

const startButton = (id: string) => document.querySelector<HTMLButtonElement>(`[data-nv-action="chapter-start-${id}"]`);
const note = (id: string) => document.getElementById(`chapter-note-${id}`);
const story = (chapter: string): SaveData =>
  ({ slotId: '1', slideId: `${chapter}.s1`, chapterId: chapter }) as SaveData;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('PE41 — Capítulos: Revisitar só o concluído', () => {
  it('regra pura', () => {
    expect(canReplayChapter({ completedChapters: ['c1'] }, 'c1')).toBe(true);
    expect(canReplayChapter({ completedChapters: ['c1'] }, 'c2')).toBe(false);
  });

  it('com partida: c1 concluído = Revisitar ligado; c2 em andamento = desligado com a nota; c3 bloqueado', async () => {
    const t = host({ saves: [story('c2')], completed: ['c1'] });
    await showChapters(t.host);
    const c1 = startButton('c1');
    const c2 = startButton('c2');
    expect(c1?.textContent).toBe('Revisitar');
    expect(c1?.disabled).toBe(false);
    expect(note('c1')).toBeNull();
    expect(c2?.textContent).toBe('Revisitar');
    expect(c2?.disabled).toBe(true);
    expect(note('c2')?.textContent).toBe(REPLAY_LOCKED_NOTE);
    expect(c2?.getAttribute('aria-describedby')).toBe('chapter-note-c2');
    // o Continuar do capítulo em andamento segue
    expect(document.querySelector<HTMLButtonElement>('[data-nv-action="chapter-continue-c2"]')?.disabled).toBe(false);
    // bloqueado: desligado e SEM a nota (não é revisita, é bloqueio)
    expect(startButton('c3')?.disabled).toBe(true);
    expect(note('c3')).toBeNull();
    c2?.click();
    c1?.click();
    expect(t.started).toEqual([{ chapter: { id: 'c1', mode: 'replay' } }]);
  });

  it('sem partida: "Começar" ligado como antes, sem nota', async () => {
    const t = host({ saves: [], completed: ['c1'] });
    await showChapters(t.host);
    for (const id of ['c1', 'c2']) {
      expect(startButton(id)?.textContent).toBe('Começar');
      expect(startButton(id)?.disabled).toBe(false);
      expect(note(id)).toBeNull();
    }
    startButton('c2')?.click();
    expect(t.started).toEqual([{ chapter: { id: 'c2', mode: 'start' } }]);
  });

  it('PE40: um save só na tela de menu não é partida ("Começar"); sem o projeto no hospedeiro, conta (como antes)', async () => {
    const onMenu = { slotId: 'quick', slideId: 'menu.s2', chapterId: 'menu' } as SaveData;
    const t = host({ saves: [onMenu] });
    await showChapters(t.host);
    expect(startButton('c1')?.textContent).toBe('Começar');
    expect(t.accepts).toBeGreaterThan(0);
    document.body.innerHTML = '';
    const old = host({ saves: [onMenu], project: false });
    await showChapters(old.host);
    expect(startButton('c1')?.textContent).toBe('Revisitar');
    expect(old.accepts).toBe(0);
  });
});
