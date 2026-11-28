/**
 * T07 — saves: instantâneo de entrada × save manual, ida e volta idempotente e mudanças de
 * CONTEÚDO na restauração (FORMATO §10).
 */
import { validateSave, type Project, type SaveData } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  decodeSaveCode,
  encodeSaveCode,
  enterSlide,
  makeCheckpoint,
  newGameState,
  restoreSave,
  snapshotSave,
  takeEntrySnapshot,
  writeWorld,
  type GameState,
} from '../src/core/index.ts';
import { makeIndex, makeProject } from './core-support.ts';

const NOW = new Date('2026-10-12T12:00:00.000Z');

function playedState(project: Project): GameState {
  const index = makeIndex(project);
  const s = newGameState(project, { chapter: 'ep1', seed: 'save' });
  enterSlide(s, 'ep1.s10', index, 'start');
  enterSlide(s, 'ep1.s14', index, 'call');
  s.vars['money'] = 120;
  s.vars['cards'] = ['CartaA', 'CartaVelha'];
  writeWorld(s.world, 'ep1.s10/5', { visible: false }, 'ep1');
  writeWorld(s.world, { identity: 'ep1:A12' }, { visible: false }, 'ep1');
  s.bgm = { track: 'TemaDoMenu', volume: 0.8 };
  s.returnTo = 'menu.s2';
  s.playtimeMs = 61_000.4;
  s.checkpoint = makeCheckpoint(s, 'ep1.s10', 'antes');
  return s;
}

describe('snapshotSave', () => {
  it('entry (autosave, onEnterApplied false) × current (manual, true); restoreSave.runOnEnter coerente', () => {
    const project = makeProject();
    const index = makeIndex(project);
    const s = playedState(project);
    takeEntrySnapshot(s);
    s.vars['money'] = 220; // o onEnter deu 100
    const auto = snapshotSave(s, project, 'auto:ep1', NOW, 'entry');
    const manual = snapshotSave(s, project, '1', NOW, 'current');
    expect(validateSave(auto).ok).toBe(true);
    expect(validateSave(manual).ok).toBe(true);
    expect(auto).toMatchObject({ onEnterApplied: false, vars: { money: 120 }, slotId: 'auto:ep1' });
    expect(manual).toMatchObject({ onEnterApplied: true, vars: { money: 220 } });
    expect(manual).toMatchObject({
      formatVersion: 1,
      projectId: 'teste',
      gameVersion: '1.2.3',
      contentVersion: 2,
      timestamp: NOW.toISOString(),
      slideId: 'ep1.s14',
      chapterId: 'ep1',
      returnTo: 'menu.s2',
      label: 'Parte B',
      playtimeMs: 61000,
      callStack: [{ returnTo: 'ep1.s10', callee: 'ep1.s14' }],
      history: ['ep1.s10', 'ep1.s14'],
      visited: ['ep1.s10', 'ep1.s14'],
      checkpoint: { slideId: 'ep1.s10', label: 'antes' },
    });
    expect(manual).not.toHaveProperty('entry');
    // carregar o autosave roda o onEnter UMA vez; o manual não roda
    const ra = restoreSave(auto, project, index);
    const rm = restoreSave(manual, project, index);
    expect(ra.runOnEnter).toBe(true);
    expect(rm.runOnEnter).toBe(false);
    expect(ra.state.vars['money']).toBe(120);
    expect(rm.state.vars['money']).toBe(220);
    // sem instantâneo (onEnter pulado ao carregar save manual): 'entry' grava o atual, já aplicado
    const noEntry = snapshotSave(rm.state, project, 'auto:ep1', NOW, 'entry');
    expect(noEntry).toMatchObject({ onEnterApplied: true, vars: { money: 220 } });
  });

  it('save → restore → save é idempotente (e o código de save também)', () => {
    const project = makeProject();
    const index = makeIndex(project);
    const s = playedState(project);
    const save1 = snapshotSave(s, project, '2', NOW, 'current');
    const restored = restoreSave(save1, project, index);
    expect(restored.notes).toEqual([]);
    const { entry: _e, ...plain } = s;
    void _e;
    expect(restored.state).toEqual({ ...plain, playtimeMs: 61000 });
    const save2 = snapshotSave(restored.state, project, '2', NOW, 'current');
    expect(save2).toEqual(save1);
    expect(decodeSaveCode(encodeSaveCode(save2), 'teste')).toEqual(save1);
    // restaurar não muta o save
    expect(JSON.stringify(save1)).toBe(JSON.stringify(snapshotSave(s, project, '2', NOW, 'current')));
  });
});

describe('restoreSave: mudanças de conteúdo', () => {
  it('redirects (slide, pilha, histórico, checkpoint, chaves do mundo), aliases, saveFixups por contentVersion, filtros, slide inexistente → início do capítulo', () => {
    const old = makeProject();
    const save: SaveData = snapshotSave(playedState(old), old, '1', NOW, 'current');
    save.contentVersion = 1;
    // save antigo: variável com o nome antigo, variável que não existe mais
    save.vars = { Dinheiro: 77, cards: ['CartaA', 'CartaVelha'], removida: 1 };
    save.visited = ['ep1.s10', 'ep1.s14', 'ep1.s999'];
    save.history = ['ep1.s999', 'ep1.s10', 'ep1.s14'];

    const project = makeProject();
    project.redirects = {
      slides: { 'ep1.s14': 'ep1.s15', 'ep1.s10': 'ep1.s11' },
      objects: { 'ep1.s10/5': 'ep1.s11/8' },
    };
    project.saveFixups = [
      { before: 1, ops: [{ op: 'setVar', variable: 'money', value: 0 }] }, // já aplicada (save tem 1)
      {
        before: 2,
        description: 'nome de carta',
        ops: [{ op: 'renameValue', variable: 'cards', from: 'CartaVelha', to: 'CartaNova' }],
      },
    ];
    const index = makeIndex(project);
    const r = restoreSave(save, project, index);
    expect(r.state.slideId).toBe('ep1.s15');
    expect(r.state.callStack).toEqual([{ returnTo: 'ep1.s11', callee: 'ep1.s15' }]);
    expect(r.state.history).toEqual(['ep1.s11', 'ep1.s15']);
    expect(r.state.visited).toEqual(['ep1.s11', 'ep1.s15']);
    expect(r.state.world.objects).toEqual({ 'ep1.s11/8': { visible: false, chapter: 'ep1' } });
    expect(r.state.checkpoint?.slideId).toBe('ep1.s11');
    expect(r.state.checkpoint?.world.objects).toEqual({ 'ep1.s11/8': { visible: false, chapter: 'ep1' } });
    expect(r.state.vars).toEqual({ money: 77, cards: ['CartaA', 'CartaNova'], name: '', keyEp1: false, stepsEp2: 0 });
    expect(r.state.checkpoint?.vars).toMatchObject({ money: 120, cards: ['CartaA', 'CartaNova'], name: '' });
    expect(r.notes.join('\n')).toMatch(/Dinheiro lida como money/);
    expect(r.notes.join('\n')).toMatch(/removida/);
    expect(r.notes.join('\n')).toMatch(/nome de carta/);
    expect(r.notes.join('\n')).toMatch(/inexistentes removida/);
    expect(r.runOnEnter).toBe(false);

    // slide apagado sem redirect → (W17, J01) o último do histórico que ainda existe — aqui o ep1.s10, que também é
    // o início do capítulo —, rodando o onEnter (os casos que diferem: `core-w17.test.ts`)
    const gone = makeProject();
    const sec = gone.chapters[1]?.sections[1];
    if (sec) sec.slides = ['ep1.s15']; // ep1.s14 apagado
    const r2 = restoreSave(save, gone, makeIndex(gone));
    expect(r2.state.slideId).toBe('ep1.s10');
    expect(r2.state.chapterId).toBe('ep1');
    expect(r2.runOnEnter).toBe(true);
    expect(r2.state.callStack).toEqual([{ returnTo: 'ep1.s10', callee: 'ep1.s14' }]);
    expect(r2.notes.some((n) => /não existe mais: indo ao último slide visto que ainda existe/.test(n))).toBe(true);
  });

  it('checkpoint em slide inexistente é descartado; returnTo inexistente sai; rng ausente vira semente derivada', () => {
    const project = makeProject();
    const save = snapshotSave(playedState(project), project, 'quick', NOW, 'current');
    if (save.checkpoint) save.checkpoint.slideId = 'ep1.s777';
    save.returnTo = 'menu.s9';
    delete save.rng;
    const r = restoreSave(save, project, makeIndex(project));
    expect(r.state.checkpoint).toBeUndefined();
    expect(r.state.returnTo).toBeUndefined();
    expect(r.state.rng).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{8}){3}$/);
    expect(restoreSave(save, project, makeIndex(project)).state.rng).toBe(r.state.rng);
  });
});
