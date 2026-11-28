/**
 * F8.09 — os construtores PUROS da revisita (`replayChapterState`) e a regra do início do jogo do PE04
 * (`storyStartSlide`), em `core/chapter-start.ts`. Projeto SINTÉTICO (capítulos `cap1`, `cap2`, extras `ext`).
 */
import { buildProjectIndex, type Project } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { replayChapterState, startChapterState, storyStartSlide } from '../src/core/chapter-start.ts';
import { newGameState, type GameState } from '../src/core/state.ts';
import { FIXTURE, clone } from './dom-support.ts';

function project(): Project {
  const p = clone(FIXTURE);
  const sec = (ch: string, ids: string[]) => ({
    id: 'main',
    title: 'P',
    file: `chapters/${ch}/main.json`,
    slides: ids,
  });
  p.chapters = [
    { id: 'ext', title: 'Extras', kind: 'launcher', start: 'ext.s1', sections: [sec('ext', ['ext.s1'])] },
    { id: 'cap1', title: 'Um', start: 'cap1.s1', sections: [sec('cap1', ['cap1.s1', 'cap1.s2'])] },
    { id: 'cap2', title: 'Dois', start: 'cap2.s1', sections: [sec('cap2', ['cap2.s1'])] },
  ];
  p.start = 'cap1.s1';
  p.variables = [
    { name: 'n', type: 'number', initial: 0, scope: 'series' },
    { name: 'k', type: 'number', initial: 1, scope: 'chapter', chapter: 'cap1' },
    { name: 'tags', type: 'list', initial: [], scope: 'series' },
  ];
  return p;
}

describe('replayChapterState (F8.09)', () => {
  const p = project();
  const index = buildProjectIndex(p);
  const campaign = (): GameState => {
    const s = newGameState(p, { seed: 'x' });
    s.slideId = 'cap2.s1';
    s.chapterId = 'cap2';
    s.vars['n'] = 5;
    s.vars['k'] = 7;
    s.visited = ['cap1.s1', 'cap1.s2', 'cap2.s1'];
    return s;
  };

  it('sem at/set = o estado do start; a partida não é tocada', () => {
    const base = campaign();
    const before = JSON.stringify(base);
    const s = replayChapterState(base, p, index, 'cap1', { returnTo: 'cap2.s1' });
    expect(s).toEqual(startChapterState(base, p, index, 'cap1', { returnTo: 'cap2.s1' }));
    expect(s.visited).toEqual(['cap2.s1']); // os pontos da campanha no capítulo revisitado não valem
    expect(s.passage).toBeUndefined(); // passagem nova na 1ª entrada
    expect(JSON.stringify(base)).toBe(before);
  });

  it('at e set aplicados no estado (antes do 1º onEnter)', () => {
    const s = replayChapterState(campaign(), p, index, 'cap1', { at: 'cap1.s2', set: { n: 9, tags: ['a', 2] } });
    expect(s.slideId).toBe('cap1.s2');
    expect(s.vars['n']).toBe(9);
    expect(s.vars['tags']).toEqual(['a', 2]);
    expect(s.vars['k']).toBe(1); // a variável de capítulo do revisitado volta ao initial
  });

  it('recusa at de outro capítulo, variável não declarada e valor de outro tipo', () => {
    expect(() => replayChapterState(null, p, index, 'cap1', { at: 'cap2.s1' })).toThrow(RangeError);
    expect(() => replayChapterState(null, p, index, 'cap1', { set: { zz: 1 } })).toThrow(/não declarada/);
    expect(() => replayChapterState(null, p, index, 'cap1', { set: { n: 'x' } })).toThrow(/tipo number/);
    expect(() => replayChapterState(null, p, index, 'nada')).toThrow(RangeError);
  });
});

describe('storyStartSlide (PE04)', () => {
  const ch = (start: string, kind?: 'story' | 'launcher') => (kind ? { start, kind } : { start });

  it('o 1º capítulo story, mesmo com launcher antes; sem kind = story', () => {
    expect(storyStartSlide([ch('ext.s1', 'launcher'), ch('cap1.s1', 'story')])).toBe('cap1.s1');
    expect(storyStartSlide([ch('ext.s1', 'launcher'), ch('cap1.s1')])).toBe('cap1.s1');
    expect(storyStartSlide([ch('cap1.s1'), ch('ext.s1', 'launcher')])).toBe('cap1.s1');
  });

  it('o declarado vence quando existe; só launcher = o 1º; vazio = undefined', () => {
    const exists = (s: string) => s === 'cap2.s1';
    expect(storyStartSlide([ch('cap1.s1')], 'cap2.s1', exists)).toBe('cap2.s1');
    expect(storyStartSlide([ch('cap1.s1')], 'sumiu', exists)).toBe('cap1.s1');
    expect(storyStartSlide([ch('ext.s1', 'launcher'), ch('ext.s9', 'launcher')])).toBe('ext.s1');
    expect(storyStartSlide([])).toBeUndefined();
  });
});
