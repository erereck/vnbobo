/**
 * T07 — estado do jogo: novo jogo, capítulos (série × capítulo, FORMATO §4.2), entrada em
 * slide (histórico, visitados, pilha — FORMATO §8.2), checkpoint/retry, `endShow`.
 */
import { CALL_STACK_LIMIT, HISTORY_LIMIT } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  baseVisible,
  enterSlide,
  endShowDestination,
  makeCheckpoint,
  newGameState,
  restoreSave,
  retryState,
  snapshotSave,
  startChapterState,
  continueChapterState,
  takeEntrySnapshot,
  writeWorld,
  type GameState,
} from '../src/core/index.ts';
import { makeIndex, makeProject } from './core-support.ts';

const project = makeProject();
const index = makeIndex(project);

function played(): GameState {
  const s = newGameState(project, { chapter: 'ep1', seed: 'p' });
  enterSlide(s, 'ep1.s10', index, 'start');
  enterSlide(s, 'ep1.s11', index, 'next');
  s.vars['money'] = 300;
  s.vars['cards'] = ['A'];
  s.vars['keyEp1'] = true;
  s.vars['stepsEp2'] = 4;
  writeWorld(s.world, 'ep1.s10/5', { visible: false }, 'ep1');
  writeWorld(s.world, { identity: 'ep1:A12' }, { visible: false }, 'ep1');
  writeWorld(s.world, 'ep2.s20/3', { text: 'x' }, 'ep2');
  s.visited.push('ep2.s20', 'ep2.s21');
  s.callStack.push({ returnTo: 'ep1.s10', callee: 'ep1.s11' });
  s.checkpoint = makeCheckpoint(s);
  s.playtimeMs = 1234;
  return s;
}

describe('newGameState', () => {
  it('initial, mundo vazio, semente nova, checkpoint/histórico/visitados/pilha limpos; posição no start', () => {
    const a = newGameState(project, { seed: 'um' });
    expect(a).toEqual({
      slideId: 'menu.s1',
      chapterId: 'menu',
      vars: { money: 50, cards: [], name: '', keyEp1: false, stepsEp2: 0 },
      world: { objects: {}, identities: {} },
      callStack: [],
      history: [],
      visited: [],
      bgm: null,
      playtimeMs: 0,
      rng: a.rng,
    });
    expect(newGameState(project, { seed: 'um' }).rng).toBe(a.rng);
    expect(newGameState(project, { seed: 'dois' }).rng).not.toBe(a.rng);
    expect(newGameState(project).rng).not.toBe(newGameState(project).rng);
    const ep2 = newGameState(project, { chapter: 'ep2', seed: 'x' });
    expect([ep2.slideId, ep2.chapterId]).toEqual(['ep2.s20', 'ep2']);
    // cópias: mexer no estado não muda o projeto
    (a.vars['cards'] as string[]).push('X');
    expect(project.variables[1]?.initial).toEqual([]);
    expect(() => newGameState(project, { chapter: 'nada' })).toThrow(/inexistente/);
  });
});

describe('startChapterState / continueChapterState', () => {
  it('start: zera variáveis chapter DESTE capítulo, desfaz o mundo feito nele, tira visitados dele; series de base; returnTo', () => {
    const base = played();
    const s = startChapterState(base, project, index, 'ep1', { returnTo: 'menu.s2' });
    expect(s.slideId).toBe('ep1.s10');
    expect(s.chapterId).toBe('ep1');
    expect(s.vars).toEqual({ money: 300, cards: ['A'], name: '', keyEp1: false, stepsEp2: 4 });
    expect(s.world).toEqual({ objects: { 'ep2.s20/3': { text: 'x', chapter: 'ep2' } }, identities: {} });
    expect(s.visited).toEqual(['ep2.s20', 'ep2.s21']);
    expect(s.callStack).toEqual([]);
    expect(s.history).toEqual([]);
    expect(s.checkpoint).toBeUndefined();
    expect(s.returnTo).toBe('menu.s2');
    expect(s.playtimeMs).toBe(1234);
    expect(s.rng).toBe(base.rng);
    // base intacta
    expect(base.vars['keyEp1']).toBe(true);
    // sem base: tudo initial
    const fresh = startChapterState(null, project, index, 'ep2', { seed: 'z' });
    expect(fresh.vars).toEqual({ money: 50, cards: [], name: '', keyEp1: false, stepsEp2: 0 });
    expect(fresh.slideId).toBe('ep2.s20');
  });

  it('continue: posição/mundo/chapter do save do capítulo; series de base; sem save = start', () => {
    const base = played();
    // save antigo do ep2 (outra partida): dinheiro 10, passo 9, mundo do ep2 e um mundo velho do ep1
    const old = newGameState(project, { chapter: 'ep2', seed: 'o' });
    enterSlide(old, 'ep2.s21', index, 'next');
    old.vars['money'] = 10;
    old.vars['stepsEp2'] = 9;
    writeWorld(old.world, 'ep2.s21/7', { visible: false }, 'ep2');
    writeWorld(old.world, 'ep1.s10/5', { visible: true }, 'ep1');
    old.callStack.push({ returnTo: 'ep2.s20', callee: 'ep2.s21' });
    const s = continueChapterState(base, old, project, index, 'ep2', { returnTo: 'menu.s2' });
    expect(s.slideId).toBe('ep2.s21');
    expect(s.chapterId).toBe('ep2');
    expect(s.vars).toEqual({ money: 300, cards: ['A'], name: '', keyEp1: true, stepsEp2: 9 });
    expect(s.world.objects).toEqual({
      'ep1.s10/5': { visible: false, chapter: 'ep1' }, // o ep1 do jogo em andamento é mais novo
      'ep2.s21/7': { visible: false, chapter: 'ep2' },
    });
    expect(s.world.identities).toEqual({ 'ep1:A12': { visible: false, chapter: 'ep1' } });
    expect(s.callStack).toEqual([{ returnTo: 'ep2.s20', callee: 'ep2.s21' }]);
    expect(s.history).toEqual(['ep2.s21']);
    expect(s.visited).toEqual(['ep1.s10', 'ep1.s11', 'ep2.s21']);
    expect(s.returnTo).toBe('menu.s2');
    // sem base: tudo do save do capítulo
    const alone = continueChapterState(null, old, project, index, 'ep2');
    expect(alone.vars['money']).toBe(10);
    expect(alone.world).toEqual(old.world);
    // sem save do capítulo = start
    expect(continueChapterState(base, null, project, index, 'ep1')).toEqual(
      startChapterState(base, project, index, 'ep1'),
    );
  });
});

describe('enterSlide: histórico, visitados, pilha', () => {
  it('histórico com o atual por último; reentrar no mesmo slide não duplica; limite; visitados sem limite', () => {
    const s = newGameState(project, { chapter: 'ep1', seed: 'h' });
    enterSlide(s, 'ep1.s10', index, 'start');
    enterSlide(s, 'ep1.s10', index, 'goto');
    expect(s.history).toEqual(['ep1.s10']);
    // lastViewed vai e volta (entra no histórico como qualquer navegação)
    enterSlide(s, 'ep1.s11', index, 'next');
    enterSlide(s, 'ep1.s10', index, 'lastViewed');
    enterSlide(s, 'ep1.s11', index, 'lastViewed');
    expect(s.history).toEqual(['ep1.s10', 'ep1.s11', 'ep1.s10', 'ep1.s11']);
    expect(s.visited).toEqual(['ep1.s10', 'ep1.s11']);
    const ids = Array.from({ length: HISTORY_LIMIT + 20 }, (_, i) => `ep1.s${1000 + i}`);
    for (const id of ids) enterSlide(s, id, index, 'goto');
    expect(s.history).toHaveLength(HISTORY_LIMIT);
    expect(s.history.at(-1)).toBe(ids.at(-1));
    expect(s.visited).toHaveLength(ids.length + 2);
    expect(s.chapterId).toBe('ep1');
    enterSlide(s, 'ep2.s20', index, 'goto');
    expect(s.chapterId).toBe('ep2');
  });

  it('call empilha {returnTo, callee}; estouro descarta o mais antigo com aviso; return desempilha; gameOver limpa', () => {
    const s = newGameState(project, { chapter: 'ep1', seed: 'c' });
    enterSlide(s, 'ep1.s10', index, 'start');
    enterSlide(s, 'ep1.s14', index, 'call');
    expect(s.callStack).toEqual([{ returnTo: 'ep1.s10', callee: 'ep1.s14' }]);
    enterSlide(s, 'ep1.s10', index, 'return');
    expect(s.callStack).toEqual([]);
    expect(s.history).toEqual(['ep1.s10', 'ep1.s14', 'ep1.s10']);
    const logs: string[] = [];
    for (let i = 0; i < CALL_STACK_LIMIT + 3; i++)
      enterSlide(s, i % 2 ? 'ep1.s11' : 'ep1.s13', index, 'call', (_l, m) => logs.push(m));
    expect(s.callStack).toHaveLength(CALL_STACK_LIMIT);
    // 67 chamadas: os quadros 0, 1 e 2 saíram; o mais antigo restante é o 3º (s13 → s11)
    expect(s.callStack[0]).toEqual({ returnTo: 'ep1.s13', callee: 'ep1.s11' });
    expect(logs).toHaveLength(3);
    enterSlide(s, 'ep1.s15', index, 'gameOver');
    expect(s.callStack).toEqual([]);
  });

  it('pilha limpa em newGame, startChapter, load (vem do save), gameOver e retry (vem do checkpoint)', () => {
    const s = played();
    expect(newGameState(project, { seed: 'n' }).callStack).toEqual([]);
    expect(startChapterState(s, project, index, 'ep1').callStack).toEqual([]);
    const cpStack = s.checkpoint?.callStack;
    s.callStack.push({ returnTo: 'ep1.s11', callee: 'ep1.s13' });
    const loaded = restoreSave(snapshotSave(s, project, '1', new Date(0), 'current'), project, index).state;
    expect(loaded.callStack).toEqual(s.callStack);
    expect(retryState(s, index)?.callStack).toEqual(cpStack);
    expect(enterSlide(s, 'ep1.s15', index, 'gameOver').callStack).toEqual([]);
  });

  it('takeEntrySnapshot guarda o estado ANTES do onEnter (sem entry aninhado); enterSlide apaga o anterior', () => {
    const s = newGameState(project, { chapter: 'ep1', seed: 'e' });
    enterSlide(s, 'ep1.s10', index, 'start');
    takeEntrySnapshot(s);
    s.vars['money'] = 999; // onEnter
    expect(s.entry?.vars['money']).toBe(50);
    expect(s.entry).not.toHaveProperty('entry');
    takeEntrySnapshot(s);
    expect(s.entry).not.toHaveProperty('entry');
    enterSlide(s, 'ep1.s11', index, 'next');
    expect(s.entry).toBeUndefined();
  });
});

describe('checkpoint, retry, endShow, mundo', () => {
  it('retry restaura variáveis/mundo/pilha/visitados/música do checkpoint; sem checkpoint = null', () => {
    const s = played();
    s.bgm = { track: 'TemaDoMenu' };
    s.checkpoint = makeCheckpoint(s, 'ep1.s10', 'batalha');
    s.vars['money'] = 0;
    writeWorld(s.world, 'ep1.s11/2', { visible: false }, 'ep1');
    s.bgm = { track: 'FimDeJogo' };
    const r = retryState(s, index);
    expect(r?.slideId).toBe('ep1.s10');
    expect(r?.vars['money']).toBe(300);
    expect(r?.world.objects['ep1.s11/2']).toBeUndefined();
    expect(r?.bgm).toEqual({ track: 'TemaDoMenu' });
    expect(r?.checkpoint?.label).toBe('batalha');
    expect(r?.history).toEqual(s.history);
    expect(retryState(newGameState(project, { seed: 'x' }), index)).toBeNull();
  });

  it('endShow volta ao returnTo; sem ele, project.start; no capítulo do start, à tela de título', () => {
    // F8.04: a regra da F0 é a de `lastChapterEnd: 'start'` (o padrão dos importados; os 16 casos: core-f8-title)
    const f0 = { ...project, player: { ...project.player, lastChapterEnd: 'start' as const } };
    const s = newGameState(project, { chapter: 'ep1', seed: 'x' });
    expect(endShowDestination(s, f0, index)).toEqual({ kind: 'slide', slide: 'menu.s1' });
    s.returnTo = 'menu.s2';
    expect(endShowDestination(s, f0, index)).toEqual({ kind: 'slide', slide: 'menu.s2' });
    const m = newGameState(project, { seed: 'm' });
    expect(endShowDestination(m, f0, index)).toEqual({ kind: 'title' });
  });

  it('baseVisible: mundo visible:false/visibleWhen falso escondem; mundo visible:true tira o hidden', () => {
    const world = { objects: {}, identities: {} } as GameState['world'];
    const o = { id: 'ep1.s10/2', identity: 'npc', hidden: true };
    expect(baseVisible(o, world)).toBe(false);
    writeWorld(world, { identity: 'npc' }, { visible: true }, 'ep1');
    expect(baseVisible(o, world)).toBe(true);
    expect(baseVisible(o, world, false)).toBe(false);
    writeWorld(world, 'ep1.s10/2', { visible: false }, 'ep1');
    expect(baseVisible(o, world)).toBe(false);
  });
});
