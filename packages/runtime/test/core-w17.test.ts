/**
 * W17 (caça a bugs pelo uso real) — consertos do grupo player no núcleo PURO do runtime (`core/save.ts`,
 * `core/state.ts`). Cada bloco nomeia o achado (`local/.cache/w17/CONFIRM.*.json`, privado). Projeto SINTÉTICO.
 */
import type { Project, SaveData } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  endShowDestination,
  enterSlide,
  makeCheckpoint,
  newGameState,
  restoreSave,
  snapshotSave,
  startChapterState,
} from '../src/core/index.ts';
import { makeIndex, makeProject } from './core-support.ts';

const NOW = new Date('2026-10-23T12:00:00.000Z');

/** Joga ep1.s10 → s11 → s13 → s14 e grava (manual) em s14. */
function savedAt(project: Project, path: string[] = ['ep1.s10', 'ep1.s11', 'ep1.s13', 'ep1.s14']): SaveData {
  const index = makeIndex(project);
  const s = newGameState(project, { chapter: 'ep1', seed: 'w17' });
  for (const [i, id] of path.entries()) enterSlide(s, id, index, i === 0 ? 'start' : 'next');
  return snapshotSave(s, project, '1', NOW, 'current');
}

/** O projeto da versão nova SEM `ids` (apagados sem redirecionamento — Reimportar, edição à mão). */
function without(ids: string[]): Project {
  const p = makeProject();
  for (const ch of p.chapters)
    for (const sec of ch.sections) {
      sec.slides = sec.slides.filter((id) => !ids.includes(id));
      if (sec.hidden) sec.hidden = sec.hidden.filter((id) => !ids.includes(id));
    }
  return p;
}

describe('J01 — save num slide que o autor apagou (sem redirecionamento)', () => {
  it('volta ao último slide do histórico que ainda existe (não ao começo do capítulo) e avisa', () => {
    const save = savedAt(makeProject());
    const next = without(['ep1.s14']);
    const r = restoreSave(save, next, makeIndex(next));
    expect(r.state.slideId).toBe('ep1.s13');
    expect(r.state.chapterId).toBe('ep1');
    expect(r.relocated).toEqual({ from: 'ep1.s14', to: 'ep1.s13', via: 'history' });
    expect(r.runOnEnter).toBe(true);
    expect(r.notes.join('\n')).toMatch(
      /ep1\.s14 não existe mais: indo ao último slide visto que ainda existe \(ep1\.s13\)/,
    );
  });

  it('pula os do histórico que também sumiram; sem nenhum do capítulo, o início do capítulo (como antes)', () => {
    const save = savedAt(makeProject());
    const p1 = without(['ep1.s14', 'ep1.s13']);
    expect(restoreSave(save, p1, makeIndex(p1)).state.slideId).toBe('ep1.s11');
    // histórico só de OUTRO capítulo (o menu do launcher): o início do capítulo do save, não o menu
    const fromMenu = savedAt(makeProject(), ['menu.s1', 'ep1.s14']);
    const p2 = without(['ep1.s14']);
    const r = restoreSave(fromMenu, p2, makeIndex(p2));
    expect(r.state.slideId).toBe('ep1.s10');
    expect(r.relocated?.via).toBe('chapter');
  });

  it('o slide do save existe: nada muda (sem `relocated`)', () => {
    const project = makeProject();
    const r = restoreSave(savedAt(project), project, makeIndex(project));
    expect(r.state.slideId).toBe('ep1.s14');
    expect(r.relocated).toBeUndefined();
  });
});

describe('codigo-03 — variável com o TIPO trocado entre versões', () => {
  /** v1: `name` era Texto e `money` Número; v2: `name` → Número, `money` → Texto, `keyEp1` (booleano) → Lista… */
  function v2(): Project {
    const p = makeProject();
    for (const v of p.variables) {
      if (v.name === 'name') {
        v.type = 'number';
        v.initial = 0;
      } else if (v.name === 'money') {
        v.type = 'string';
        v.initial = '';
      } else if (v.name === 'keyEp1') {
        v.type = 'number';
        v.initial = 0;
      } else if (v.name === 'cards') {
        v.type = 'string';
        v.initial = '';
      }
    }
    p.variables.push({ name: 'flag', type: 'boolean', initial: false, scope: 'series' });
    p.variables.push({ name: 'lista', type: 'list', initial: [], scope: 'series' });
    return p;
  }

  it('o valor salvo vai para o tipo declarado HOJE: "30" → 30, 120 → "120", verdadeiro → 1, lista → texto', () => {
    const v1 = makeProject();
    v1.variables.push({ name: 'flag', type: 'string', initial: '', scope: 'series' });
    v1.variables.push({ name: 'lista', type: 'string', initial: '', scope: 'series' });
    const save = savedAt(v1);
    save.vars = { ...save.vars, name: '30', money: 120, keyEp1: true, cards: ['A', 'B'], flag: 'sim', lista: 'x' };
    const p = v2();
    const r = restoreSave(save, p, makeIndex(p));
    expect(r.state.vars).toMatchObject({ name: 30, money: '120', keyEp1: 1, cards: 'A, B', flag: true, lista: [] });
    expect(typeof r.state.vars['name']).toBe('number');
    const notes = r.notes.join('\n');
    expect(notes).toMatch(/variável name convertida para number: "30" → 30/);
    expect(notes).toMatch(/variável lista não é mais do tipo do save \("x"\): voltou ao valor inicial/);
  });

  it('texto que não é número vira o `initial`; "3,5" (vírgula decimal) vira 3,5; o checkpoint passa pela mesma regra', () => {
    const v1 = makeProject();
    const index1 = makeIndex(v1);
    const s = newGameState(v1, { chapter: 'ep1', seed: 'w17' });
    enterSlide(s, 'ep1.s10', index1, 'start');
    s.vars['name'] = '3,5';
    s.checkpoint = makeCheckpoint(s, 'ep1.s10');
    s.vars['name'] = 'Ana';
    const save = snapshotSave(s, v1, '1', NOW, 'current');
    const p = v2();
    const r = restoreSave(save, p, makeIndex(p));
    expect(r.state.vars['name']).toBe(0);
    expect(r.state.checkpoint?.vars['name']).toBe(3.5);
  });

  it('valores já no tipo certo não mudam e não geram nota', () => {
    const project = makeProject();
    const r = restoreSave(savedAt(project), project, makeIndex(project));
    expect(r.notes.filter((n) => /variável/.test(n))).toEqual([]);
  });
});

describe('codigo-07 — o redirecionamento de um slide apagado não deixa o histórico com o MESMO slide repetido', () => {
  it('s10 → s11 → s13 com s11 apagado (redireciona para s13): histórico [s10, s13]; o Voltar (lastViewed) vai a s10', () => {
    const old = makeProject();
    const save = savedAt(old, ['ep1.s10', 'ep1.s11', 'ep1.s13']);
    expect(save.history).toEqual(['ep1.s10', 'ep1.s11', 'ep1.s13']);
    const next = without(['ep1.s11']);
    next.redirects = { slides: { 'ep1.s11': 'ep1.s13' } };
    const r = restoreSave(save, next, makeIndex(next));
    expect(r.state.history).toEqual(['ep1.s10', 'ep1.s13']);
    expect(r.state.visited).toEqual(['ep1.s10', 'ep1.s13']);
    // `lastViewed` = o penúltimo do histórico
    expect(r.state.history[r.state.history.length - 2]).toBe('ep1.s10');
  });

  it('o filtro de apagados (sem redirecionamento) também não deixa vizinhos iguais', () => {
    const save = savedAt(makeProject(), ['ep1.s10', 'ep1.s13', 'ep1.s11', 'ep1.s13']);
    const next = without(['ep1.s11']);
    expect(restoreSave(save, next, makeIndex(next)).state.history).toEqual(['ep1.s10', 'ep1.s13']);
  });
});

describe('J04 — o endShow que volta ao slide que abriu o capítulo consome o returnTo', () => {
  it('launcher (menu.s2) → ep1 → endShow → menu.s2: returnTo apagado; o "Sair" do menu (endShow) vai ao título', () => {
    const project = makeProject();
    const index = makeIndex(project);
    const s = newGameState(project, { seed: 'w17' });
    enterSlide(s, 'menu.s2', index, 'start');
    const ep = startChapterState(s, project, index, 'ep1', { returnTo: 'menu.s2' });
    enterSlide(ep, 'ep1.s10', index, 'startChapter');
    expect(endShowDestination(ep, project, index)).toEqual({ kind: 'slide', slide: 'menu.s2' });
    enterSlide(ep, 'menu.s2', index, 'endShow');
    expect(ep.returnTo).toBeUndefined();
    // o capítulo do menu é o de `project.start`: endShow = tela de título (antes: o próprio menu.s2, nada acontecia)
    expect(endShowDestination(ep, project, index)).toEqual({ kind: 'title' });
  });

  it('outras entradas no mesmo slide (goto) não mexem no returnTo', () => {
    const project = makeProject();
    const index = makeIndex(project);
    const s = newGameState(project, { seed: 'w17', chapter: 'ep1' });
    s.returnTo = 'menu.s2';
    enterSlide(s, 'menu.s2', index, 'goto');
    expect(s.returnTo).toBe('menu.s2');
  });
});
