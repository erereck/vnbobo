/**
 * F8 (S1) — a extração mecânica do núcleo: os módulos novos (`eval-functions`, `passage`, `menu`, `chapter-start`,
 * `end`, `effect-filter`, `sensitive`, `expr-cache`) e a API pública de antes (o barril `core/index.ts` reexporta as
 * MESMAS funções de onde elas foram morar); os ganchos vazios não mudam nada. Projeto SINTÉTICO (`core-support.ts`).
 */
import { emptyPlayerProfile, type Effect, type MenuAction } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import * as core from '../src/core/index.ts';
import * as chapterStart from '../src/core/chapter-start.ts';
import * as end from '../src/core/end.ts';
import { effectAllowed, prefsSlide } from '../src/core/effect-filter.ts';
import * as evalFunctions from '../src/core/eval-functions.ts';
import { evaluate, interpolateCached, toExpr, toJson } from '../src/core/expr-cache.ts';
import { menuEffect, runMenuAction, type MenuName } from '../src/core/menu.ts';
import { onChoiceActivated, onSlideEntered, passageFunctions } from '../src/core/passage.ts';
import { sensitiveSlide } from '../src/core/sensitive.ts';
import { compileTimeline } from '../src/core/timeline.ts';
import { effect, fakeHost, harness, makeIndex, makeProject, slideWith, textShape } from './core-support.ts';

describe('API pública de antes = as funções dos módulos novos', () => {
  it('o barril do núcleo reexporta as MESMAS funções (nada some, nada duplica)', () => {
    expect(core.createEvalContext).toBe(evalFunctions.createEvalContext);
    expect(core.createProfileEvalContext).toBe(evalFunctions.createProfileEvalContext);
    expect(core.plainTextOf).toBe(evalFunctions.plainTextOf);
    expect(core.startChapterState).toBe(chapterStart.startChapterState);
    expect(core.continueChapterState).toBe(chapterStart.continueChapterState);
    expect(core.endShowDestination).toBe(end.endShowDestination);
  });

  it('os módulos internos novos NÃO entram no barril (API pública só cresce por pedido ao arquiteto)', () => {
    for (const name of [
      'passageFunctions',
      'onSlideEntered',
      'onChoiceActivated',
      'menuEffect',
      'runMenuAction',
      'effectAllowed',
      'prefsSlide',
      'sensitiveSlide',
      'evaluate',
      'toExpr',
    ])
      expect(Object.hasOwn(core, name)).toBe(false);
  });
});

describe('eval-functions + passage (F8.14, F8.04)', () => {
  it('as funções de passagem (S0 marco 1: os stubs inertes here/times/chosen) — o contexto do jogo continua com EXATAMENTE as de GAME_FUNCTIONS', () => {
    const h = harness();
    const env = { state: h.state, rng: h.rng, tables: new Map(), profile: h.profile, slide: null };
    // S0 marco 1 (janela no runtime): os 3 stubs inertes; os valores estão em `core-f8-s0-window.test.ts`
    expect(Object.keys(passageFunctions(env)).sort()).toEqual(['chosen', 'here', 'times']);
    const names = Object.keys(evalFunctions.createEvalContext(env).functions ?? {}).sort();
    expect(names).toEqual(Object.keys(core.createEvalContext(env).functions ?? {}).sort());
  });

  it('os ganchos de passagem só mexem na passagem (F8.14: o resto do estado não muda)', () => {
    const h = harness();
    const before = JSON.stringify(h.state);
    const ctx = { state: h.state, project: h.project, index: h.index };
    onSlideEntered(ctx, null, 'ep1.s10', { via: 'newGame', fresh: true, loaded: false });
    onSlideEntered(ctx, 'ep1.s10', 'ep1.s11', { via: 'goto', fresh: false, loaded: false });
    onChoiceActivated(ctx, 'ep1.s10', 'ep1.s10/1');
    const { passage, ...rest } = h.state;
    expect(JSON.stringify(rest)).toBe(before);
    expect(passage).toEqual({
      section: 'ep1/a',
      visits: { 'ep1.s10': 1, 'ep1.s11': 1 },
      chosen: { 'ep1.s10': 'ep1.s10/1' },
    });
  });
});

describe('expr-cache (o cache único do intérprete e do contexto)', () => {
  it('avaliar, interpolar e converter como antes', () => {
    const h = harness();
    h.state.vars['money'] = 7;
    expect(evaluate('money + 1', h.ctx.eval)).toBe(8);
    expect(interpolateCached('tem {money}', h.ctx.eval)).toBe('tem 7');
    expect(toJson(['a', 1, true])).toEqual(['a', 1, true]);
    expect(toExpr({ a: 1 })).toBeNull();
    expect(toExpr(undefined)).toBeNull();
    expect(toExpr([1, [2]])).toEqual([1, [2]]);
  });
});

describe('menu (F8.04)', () => {
  it('o ramo `menu` do intérprete pede o menu ao jogo (a ação continua igual)', async () => {
    const f = fakeHost();
    const a: MenuAction = { do: 'menu', menu: 'settings' };
    runMenuAction(a, f.host);
    expect(f.calls).toEqual([['openMenu', 'settings']]);
    const h = harness({ host: fakeHost() });
    await core.runActions([{ do: 'menu', menu: 'save' }], h.ctx);
    expect(h.fake.calls).toEqual([['openMenu', 'save']]);
  });

  it('o efeito de cada menu: pausa; título/capítulos saem do slide; o resto abre por cima (com ou sem capacidades)', () => {
    const all: MenuName[] = ['pause', 'title', 'save', 'load', 'chapters', 'settings', 'inventory'];
    const got = Object.fromEntries(all.map((m) => [m, menuEffect(m)]));
    expect(got).toEqual({
      pause: { kind: 'pause' },
      title: { kind: 'halt', reason: 'title' },
      save: { kind: 'overlay' },
      load: { kind: 'overlay' },
      chapters: { kind: 'halt', reason: 'chapters' },
      settings: { kind: 'overlay' },
      inventory: { kind: 'overlay' },
    });
    const quit = (): void => undefined;
    for (const m of all) expect(menuEffect(m, { quit })).toEqual(got[m]);
  });
});

describe('effect-filter (F8.07) e o gancho do compileTimeline', () => {
  const slide = slideWith('ep1.s10', [textShape('ep1.s10/1', 'olá'), textShape('ep1.s10/2', 'mundo')], {
    timeline: {
      main: [
        {
          trigger: 'auto',
          effects: [
            effect('ep1.s10/1', [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 }]),
            effect('ep1.s10/2', [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 }], {
              delay: 500,
            }),
          ],
        },
      ],
    },
  });

  it('hoje todo efeito é permitido e o slide resolvido passa igual', () => {
    const prefs = emptyPlayerProfile('teste').prefs;
    const e = slide.timeline?.main[0]?.effects[0] as Effect;
    expect(effectAllowed(e, prefs)).toBe(true);
    const r = { slide, chain: [], inherited: new Map(), layoutObjects: new Set(), lines: [], line: null };
    expect(prefsSlide(r as never, prefs)).toBe(r);
    expect(sensitiveSlide(r as never, prefs, emptyPlayerProfile('teste'))).toBe(r);
  });

  it('`opts.allow`: sem filtro = igual a antes; o efeito recusado fica de fora (sem trilha, fora do fim do grupo)', () => {
    const plain = compileTimeline(slide, () => null);
    const allowAll = compileTimeline(slide, () => null, { allow: () => true });
    expect(allowAll).toEqual(plain);
    expect(plain.targets).toEqual(['ep1.s10/1', 'ep1.s10/2']);
    expect(plain.autoEnd).toBeGreaterThanOrEqual(500);
    const onlyFirst = compileTimeline(slide, () => null, { allow: (e) => e.target.object === 'ep1.s10/1' });
    expect(onlyFirst.targets).toEqual(['ep1.s10/1']);
    expect(onlyFirst.autoEnd).toBeLessThan(500);
  });
});

describe('chapter-start (F8.09) e end (F8.04): mesmas regras', () => {
  it('startChapter start/continue e o destino do endShow, pelos módulos novos', () => {
    const project = makeProject();
    const index = makeIndex(project);
    const base = core.newGameState(project, { chapter: 'ep1', seed: 's' });
    const st = chapterStart.startChapterState(base, project, index, 'ep1', { returnTo: 'menu.s1' });
    expect(st.slideId).toBe('ep1.s10');
    expect(st.returnTo).toBe('menu.s1');
    expect(chapterStart.continueChapterState(base, null, project, index, 'ep1', {})).toEqual(
      chapterStart.startChapterState(base, project, index, 'ep1', {}),
    );
    expect(end.endShowDestination(st, project, index)).toEqual({ kind: 'slide', slide: 'menu.s1' });
    const noReturn = { ...st };
    delete noReturn.returnTo;
    // F8.04: sem `returnTo`, o 1º slide do jogo é a regra `lastChapterEnd: 'start'` (a da F0; os 16 casos: core-f8-title)
    const f0 = { ...project, player: { ...project.player, lastChapterEnd: 'start' as const } };
    expect(end.endShowDestination(noReturn, f0, index)).toEqual({ kind: 'slide', slide: 'menu.s1' });
    expect(end.endShowDestination(noReturn, project, index)).toEqual({ kind: 'title' });
  });
});
