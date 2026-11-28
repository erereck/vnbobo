// @vitest-environment happy-dom
/**
 * F8.09 — a tela de Capítulos (`chapters/chapters.ts`) sem o Edge: o modo do botão (Revisitar = `replay` só com
 * partida gravada E a revisita ligada — `ChaptersHost.canReplay`; senão o "Começar" de sempre) e o texto do capítulo
 * bloqueado (`lockedTitle` ou "Capítulo N", nunca o título). Hospedeiro FALSO; capítulos SINTÉTICOS.
 */
import { emptyPlayerProfile, type Chapter, type SaveData } from '@vnbobo/format';
import type { SaveStore } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { chapterStartMode, lockedChapterLabel, showChapters, type ChaptersHost } from '../src/chapters/chapters.ts';
import type { StartFrom } from '../src/title/title.ts';
import { UiLayer } from '../src/ui.ts';

const SECRET = 'Titulo Oculto Qv';

const chapters: Chapter[] = [
  { id: 'cap1', title: 'Um', start: 'cap1.s1', sections: [] },
  { id: 'cap2', title: SECRET, start: 'cap2.s1', sections: [], unlockWhen: 'flag("nunca_qv")' },
  { id: 'cap3', title: SECRET, start: 'cap3.s1', sections: [], unlockWhen: 'false', lockedTitle: 'Lacrado Kz' },
] as Chapter[];

function host(opts: { save: boolean; canReplay?: boolean }): { host: ChaptersHost; started: StartFrom[] } {
  const started: StartFrom[] = [];
  const ui = new UiLayer(document.body);
  const storage = {
    latest: () => Promise.resolve(opts.save ? ({ slotId: '1', slideId: 'cap1.s1' } as SaveData) : null),
  } as unknown as SaveStore;
  const h: ChaptersHost = {
    doc: document,
    ui: () => ui,
    storage: () => storage,
    // PE41: o Revisitar só vale para capítulo concluído — cap1 concluído no perfil
    profile: () => ({ ...emptyPlayerProfile('sintetico'), completedChapters: ['cap1'] }),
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
  };
  if (opts.canReplay !== undefined) h.canReplay = () => opts.canReplay as boolean;
  return { host: h, started };
}

const startButton = (id: string) => document.querySelector<HTMLButtonElement>(`[data-nv-action="chapter-start-${id}"]`);

afterEach(() => {
  document.body.innerHTML = '';
});

describe('F8.09 — Capítulos: revisita e sem spoiler', () => {
  it('regras puras', () => {
    expect(lockedChapterLabel({}, 2)).toBe('Capítulo 2');
    expect(lockedChapterLabel({ lockedTitle: '  ' }, 4)).toBe('Capítulo 4');
    expect(lockedChapterLabel({ lockedTitle: 'Lacrado Kz' }, 3)).toBe('Lacrado Kz');
    expect(chapterStartMode(true, true)).toBe('replay');
    expect(chapterStartMode(false, true)).toBe('start');
    expect(chapterStartMode(true, false)).toBe('start');
  });

  it('bloqueado: lockedTitle ou "Capítulo N" — o título não está no DOM', async () => {
    await showChapters(host({ save: false }).host);
    const titles = [...document.querySelectorAll('.nvp-chapter-title')].map((e) => e.textContent);
    expect(titles).toEqual(['Um', 'Capítulo 2 (bloqueado)', 'Lacrado Kz (bloqueado)']);
    expect(document.body.outerHTML).not.toContain(SECRET);
  });

  it('com partida gravada e a revisita ligada: "Revisitar" pede replay', async () => {
    const { host: h, started } = host({ save: true, canReplay: true });
    await showChapters(h);
    const b = startButton('cap1');
    expect(b?.textContent).toBe('Revisitar');
    b?.click();
    expect(started).toEqual([{ chapter: { id: 'cap1', mode: 'replay' } }]);
  });

  it('sem partida, ou sem a ligação: "Começar" (start) como antes', async () => {
    for (const opts of [{ save: false, canReplay: true }, { save: true }, { save: true, canReplay: false }]) {
      const { host: h, started } = host(opts);
      await showChapters(h);
      const b = startButton('cap1');
      expect(b?.textContent).toBe('Começar');
      b?.click();
      expect(started).toEqual([{ chapter: { id: 'cap1', mode: 'start' } }]);
      document.body.innerHTML = '';
    }
  });
});
