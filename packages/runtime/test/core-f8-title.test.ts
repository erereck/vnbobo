/**
 * F8.04 — título desenhado e saída, no NÚCLEO (Node; F8_DESENHO §1 "Fim do capítulo" e §5.1). Projeto SINTÉTICO
 * (`core-support`: launcher `menu` = capítulo de `project.start`, `ep1` = outro capítulo).
 *
 * 1. `endShowDestination` — os 16 casos: {com `returnTo`, sem} × {capítulo de `project.start`, outro} ×
 *    {`'title'`, `'start'`, ausente com `import`, ausente sem `import`}.
 * 2. `hasSave()` (`eval-functions.ts`): o índice responde; sem índice ou índice que falha = falso.
 * 3. A dependência de `hasSave()` nas regras (`logic.ts`): só o índice (não "sempre"); com o índice informado
 *    (`LogicSessionEnv.hasSave`), a regra dispara quando ele vira; sem ele, candidata a qualquer mudança (antes).
 * 4. Menus `backlog`/`quit` (`menu.ts`): abrem (efeito `overlay`); `quitlessSlide` tira o "Sair" sem a capacidade.
 */
import {
  buildProjectIndex,
  emptyPlayerProfile,
  emptySlide,
  evalExpr,
  type Action,
  type Project,
  type ResolvedSlide,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { endShowDestination } from '../src/core/end.ts';
import { createEvalContext, createProfileEvalContext, hasSaveOf } from '../src/core/eval-functions.ts';
import { createRng, enterSlide, newGameState, runActions } from '../src/core/index.ts';
import { LogicSession, exprDeps } from '../src/core/logic.ts';
import { actionsQuit, menuEffect, quitlessSlide, runMenuAction } from '../src/core/menu.ts';
import { TABLES, fakeHost, makeProject } from './core-support.ts';

// ---------------------------------------------------------------------------------------------
// 1. Fim do capítulo — 16 casos
// ---------------------------------------------------------------------------------------------

type Rule = 'title' | 'start' | 'absent+import' | 'absent';

function projectWith(rule: Rule): Project {
  const p = makeProject();
  if (rule === 'title' || rule === 'start') p.player = { ...p.player, lastChapterEnd: rule };
  if (rule === 'absent+import') p.import = { source: 'sintetico.pptm' } as unknown as NonNullable<Project['import']>;
  return p;
}

describe('F8.04 — fim do capítulo (lastChapterEnd, 16 casos)', () => {
  const rules: Rule[] = ['title', 'start', 'absent+import', 'absent'];
  const cases: { returnTo: boolean; chapter: 'menu' | 'ep1'; rule: Rule; expected: unknown }[] = [];
  for (const returnTo of [true, false])
    for (const chapter of ['menu', 'ep1'] as const)
      for (const rule of rules) {
        let expected: unknown;
        if (returnTo) expected = { kind: 'slide', slide: 'menu.s2' };
        else if (chapter === 'menu') expected = { kind: 'title' };
        else if (rule === 'start' || rule === 'absent+import') expected = { kind: 'slide', slide: 'menu.s1' };
        else expected = { kind: 'title' };
        cases.push({ returnTo, chapter, rule, expected });
      }

  it('são 16 casos distintos', () => {
    expect(cases).toHaveLength(16);
    expect(new Set(cases.map((c) => `${c.returnTo}|${c.chapter}|${c.rule}`)).size).toBe(16);
  });

  it.each(cases)('returnTo=$returnTo, capítulo $chapter, regra $rule', ({ returnTo, chapter, rule, expected }) => {
    const project = projectWith(rule);
    const index = buildProjectIndex(project);
    const state = newGameState(project, { chapter, seed: 'f804' });
    if (returnTo) state.returnTo = 'menu.s2';
    else delete state.returnTo;
    expect(endShowDestination(state, project, index)).toEqual(expected);
  });

  it('returnTo que não existe mais no projeto conta como "sem returnTo"', () => {
    const project = projectWith('start');
    const index = buildProjectIndex(project);
    const state = newGameState(project, { chapter: 'ep1', seed: 'f804' });
    state.returnTo = 'menu.s99';
    expect(endShowDestination(state, project, index)).toEqual({ kind: 'slide', slide: 'menu.s1' });
    expect(endShowDestination(state, projectWith('absent'), index)).toEqual({ kind: 'title' });
  });

  it('chamador antigo sem `player` (Pick de start) = a regra de sempre (start)', () => {
    const project = makeProject();
    const index = buildProjectIndex(project);
    expect(endShowDestination({ chapterId: 'ep1' }, { start: project.start }, index)).toEqual({
      kind: 'slide',
      slide: 'menu.s1',
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 2. hasSave()
// ---------------------------------------------------------------------------------------------

describe('F8.04 — hasSave() sobre o índice de saves', () => {
  it('o índice responde (jogo e perfil); sem índice ou índice que falha = falso, nunca lança', () => {
    const project = makeProject();
    const state = newGameState(project, { seed: 'h' });
    const profile = emptyPlayerProfile(project.id);
    let any = false;
    const saves = { hasSave: () => any };
    const game = createEvalContext({
      state,
      rng: createRng('h'),
      tables: TABLES,
      profile,
      slide: emptySlide('ep1.s10'),
      saves,
    });
    expect(evalExpr('hasSave()', game)).toBe(false);
    any = true;
    expect(evalExpr('hasSave()', game)).toBe(true);
    expect(evalExpr('hasSave()', createProfileEvalContext(profile, saves))).toBe(true);
    expect(hasSaveOf(undefined)).toBe(false);
    expect(
      hasSaveOf({
        hasSave: () => {
          throw new Error('IndexedDB fechado');
        },
      }),
    ).toBe(false);
    expect(hasSaveOf({ hasSave: () => 1 as unknown as boolean })).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// 3. Dependência nas regras
// ---------------------------------------------------------------------------------------------

async function sessionWorld(withIndex: boolean) {
  const project = makeProject();
  const index = buildProjectIndex(project);
  const ep1 = project.chapters.find((c) => c.id === 'ep1');
  if (ep1)
    ep1.watches = [{ id: 'w1', when: 'hasSave()', actions: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }] }];
  const state = newGameState(project, { chapter: 'ep1', seed: 's' });
  const slide: Slide = { ...emptySlide('ep1.s10') };
  enterSlide(state, slide.id, index, 'goto');
  const rng = createRng('l');
  const profile = emptyPlayerProfile(project.id);
  const fake = fakeHost();
  const box = { any: false };
  const saves = { hasSave: () => box.any };
  const evalCtx = () => createEvalContext({ state, rng, tables: TABLES, profile, slide, saves });
  const session = new LogicSession({
    project: () => project,
    state: () => state,
    slide: () => slide,
    evalContext: evalCtx,
    profileVersion: () => 0,
    busy: () => false,
    runOwn: async (actions: readonly Action[]) => {
      const signal = new AbortController().signal;
      await runActions(actions, { project, index, state, rng, host: fake.host, eval: evalCtx(), signal });
      return null;
    },
    navigate: async () => undefined,
    log: () => undefined,
    ...(withIndex ? { hasSave: () => saves.hasSave() } : {}),
  });
  await session.enter(true);
  return { session, state, box };
}

describe('F8.04 — a dependência de hasSave() nas regras (logic.ts)', () => {
  it('exprDeps: hasSave() depende do índice de saves (não "sempre"); misturada, soma as outras', () => {
    expect(exprDeps('hasSave()')).toMatchObject({ saves: true, always: false, profile: false, visited: false });
    const d = exprDeps('hasSave() && completed("ep1")');
    expect(d).toMatchObject({ saves: true, profile: true, always: false });
    expect(exprDeps('money > 1').saves).toBe(false);
  });

  it('com o índice informado: a regra "Quando hasSave()" dispara quando o 1º save aparece — e só então', async () => {
    const w = await sessionWorld(true);
    const before = w.state.vars['money'];
    await w.session.changed();
    expect(w.state.vars['money']).toBe(before);
    w.box.any = true;
    await w.session.changed();
    expect(w.state.vars['money']).toBe((before as number) + 1);
    // continua verdadeira: não repete
    await w.session.changed();
    expect(w.state.vars['money']).toBe((before as number) + 1);
  });

  it('sem o índice informado (jogo de antes do pedido): candidata a QUALQUER mudança, como antes', async () => {
    const w = await sessionWorld(false);
    const before = w.state.vars['money'] as number;
    w.box.any = true;
    // nada mudou no estado: nenhum ponto de avaliação a enxerga
    await w.session.changed();
    expect(w.state.vars['money']).toBe(before);
    // qualquer mudança torna a regra candidata (sempre) — e a subida do when dispara
    w.state.vars['name'] = 'x';
    await w.session.changed();
    expect(w.state.vars['money']).toBe(before + 1);
  });
});

// ---------------------------------------------------------------------------------------------
// 4. Menus backlog/quit e o "Sair" sem a capacidade
// ---------------------------------------------------------------------------------------------

const btn = (id: string, click: Action[], extra: Partial<SceneObject> = {}): SceneObject =>
  ({
    id,
    name: id,
    kind: 'shape',
    x: 0,
    y: 0,
    w: 100,
    h: 40,
    geometry: { preset: 'rect' },
    on: { click },
    ...extra,
  }) as SceneObject;

function titleResolved(): ResolvedSlide {
  const quitNested = btn('menu.s1/9', [{ do: 'if', cond: 'true', then: [{ do: 'menu', menu: 'quit' }] }]);
  const slide: Slide = {
    ...emptySlide('menu.s1'),
    objects: [
      btn('menu.s1/1', [{ do: 'load', slot: 'latest' }], { enabledWhen: 'hasSave()' } as Partial<SceneObject>),
      btn('menu.s1/2', [{ do: 'newGame' }]),
      btn('menu.s1/3', [{ do: 'menu', menu: 'backlog' }]),
      btn('menu.s1/4', [{ do: 'menu', menu: 'quit' }]),
      { id: 'menu.s1/5', name: 'grupo', kind: 'group', x: 0, y: 0, w: 10, h: 10, children: [quitNested] } as never,
    ],
    choices: { items: ['menu.s1/1', 'menu.s1/2', 'menu.s1/4', 'menu.s1/3'], initial: 3 },
  };
  return {
    slide,
    chain: [slide.id],
    layout: null,
    behavior: null,
    line: null,
    lines: [],
    inherited: new Map(),
    layoutObjects: new Set(),
    issues: [],
  };
}

describe('F8.04 — menus backlog/quit', () => {
  it('backlog e quit ABREM (o jogo congela e o player trata); nenhum lança', () => {
    expect(menuEffect('backlog')).toEqual({ kind: 'overlay' });
    expect(menuEffect('quit')).toEqual({ kind: 'overlay' });
    expect(menuEffect('quit', { quit: () => undefined })).toEqual({ kind: 'overlay' });
    const opened: string[] = [];
    runMenuAction({ do: 'menu', menu: 'backlog' }, { openMenu: (m) => opened.push(m) });
    runMenuAction({ do: 'menu', menu: 'quit' }, { openMenu: (m) => opened.push(m) });
    expect(opened).toEqual(['backlog', 'quit']);
  });

  it('sem capabilities.quit (site): os botões "Sair" somem (inclusive dentro de grupo e de um "Se"); as escolhas acompanham', () => {
    const r = titleResolved();
    const frozen = JSON.stringify(r.slide);
    const out = quitlessSlide(r, {});
    expect(out).not.toBe(r);
    expect(JSON.stringify(r.slide)).toBe(frozen); // nunca muta o recebido (cache da fonte)
    const ids = JSON.stringify(out.slide.objects);
    expect(ids).not.toContain('menu.s1/4');
    expect(ids).not.toContain('menu.s1/9');
    expect(ids).toContain('menu.s1/5'); // o grupo fica (só o filho sai)
    expect(out.slide.choices?.items).toEqual(['menu.s1/1', 'menu.s1/2', 'menu.s1/3']);
    // o inicial continua o MESMO item (o Histórico), com o índice novo
    expect(out.slide.choices?.initial).toBe(2);
    // memória: o mesmo resolvido dá o mesmo objeto
    expect(quitlessSlide(r, {})).toBe(out);
  });

  it('com capabilities.quit (pacote Windows) ou sem "Sair" no slide: o MESMO slide', () => {
    const r = titleResolved();
    expect(quitlessSlide(r, { quit: () => undefined })).toBe(r);
    const plain = { ...r, slide: { ...r.slide, objects: [btn('x/1', [{ do: 'newGame' }])], choices: undefined } };
    delete (plain.slide as { choices?: unknown }).choices;
    expect(quitlessSlide(plain as unknown as ResolvedSlide, {})).toBe(plain);
  });

  it('actionsQuit acha o pedido em qualquer ramo de "Se"', () => {
    expect(actionsQuit([{ do: 'if', cond: 'x', then: [], else: [{ do: 'menu', menu: 'quit' }] }])).toBe(true);
    expect(actionsQuit([{ do: 'menu', menu: 'title' }])).toBe(false);
    expect(actionsQuit(undefined)).toBe(false);
  });
});
