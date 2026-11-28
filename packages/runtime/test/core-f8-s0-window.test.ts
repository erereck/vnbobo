/**
 * F8 — S0 marco 1, a JANELA no runtime (`docs/F8_DESENHO.md` §1; `docs/PLANO_F8.md` S0, critério (h)): os valores e as
 * funções novas do formato chegam ao runtime INERTES até a tarefa dona — `here` falso, `times` 0, `chosen` nulo
 * (`core/passage.ts` → F8.14), `hasSave()` sobre o provedor `saves` do jogo e falso sem ele (`core/eval-functions.ts` →
 * F8.04; o índice síncrono é da F8.06), `startChapter { mode: 'replay', at, set }` segue no pedido de navegação (o jogo
 * registra e ignora até a F8.09 — `dom/revisit.ts`), os menus `backlog`/`quit` são registrados e ignorados sem congelar
 * o jogo (`core/menu.ts` → F8.04) e a embutida `join` é PURA nas regras (`core/logic.ts`). O teste de paridade
 * "funções = EXATAMENTE `GAME_FUNCTIONS`" (`core-actions.test.ts`) continua verde sem edição. Projeto SINTÉTICO.
 */
import { evalExpr, GAME_FUNCTIONS, type Action } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { createEvalContext, createProfileEvalContext, runActions } from '../src/core/index.ts';
import { exprDeps } from '../src/core/logic.ts';
import { menuEffect, runMenuAction } from '../src/core/menu.ts';
import { passageFunctions } from '../src/core/passage.ts';
import { harness } from './core-support.ts';

const envOf = (h: ReturnType<typeof harness>) => ({
  state: h.state,
  rng: h.rng,
  tables: new Map(),
  profile: h.profile,
  slide: null,
});

describe('funções de passagem e hasSave() — stubs inertes (F8.14, F8.04)', () => {
  it('here falso, times 0, chosen nulo — mesmo para um slide visitado; o argumento é conferido como o do visited', () => {
    const h = harness({ at: 'ep1.s10' });
    const ctx = createEvalContext(envOf(h));
    expect(evalExpr('visited("ep1.s10")', ctx)).toBe(true);
    expect(evalExpr('here("ep1.s10")', ctx)).toBe(false);
    expect(evalExpr('times("ep1.s10")', ctx)).toBe(0);
    expect(evalExpr('chosen("ep1.s10")', ctx)).toBeNull();
    expect(evalExpr('chosen("ep1.s10") == null && !here("ep1.s11") && times("x") == 0', ctx)).toBe(true);
    for (const f of ['here', 'times', 'chosen']) expect(() => evalExpr(`${f}(1)`, ctx), f).toThrow(/esperado texto/);
    expect(Object.keys(passageFunctions(envOf(h))).sort()).toEqual(['chosen', 'here', 'times']);
  });

  it('hasSave(): o provedor do jogo responde; sem provedor, falso — no contexto do jogo e no do perfil', () => {
    const h = harness();
    expect(evalExpr('hasSave()', createEvalContext(envOf(h)))).toBe(false);
    let any = false;
    const saves = { hasSave: () => any };
    const ctx = createEvalContext({ ...envOf(h), saves });
    expect(evalExpr('hasSave()', ctx)).toBe(false);
    any = true;
    expect(evalExpr('hasSave()', ctx)).toBe(true);
    expect(evalExpr('hasSave()', createProfileEvalContext(h.profile))).toBe(false);
    expect(evalExpr('hasSave() || completed("ep1")', createProfileEvalContext(h.profile, saves))).toBe(true);
  });

  it('paridade: o contexto do jogo tem EXATAMENTE as funções de GAME_FUNCTIONS; o do perfil, as de contexto profile', () => {
    const h = harness();
    expect(Object.keys(createEvalContext(envOf(h)).functions ?? {}).sort()).toEqual(
      GAME_FUNCTIONS.map((f) => f.name).sort(),
    );
    expect(Object.keys(createProfileEvalContext(h.profile).functions ?? {}).sort()).toEqual([
      'completed',
      'flag',
      'hasSave',
    ]);
  });
});

describe('ações novas do formato no intérprete', () => {
  it('startChapter replay: o pedido de navegação leva o modo, `at` e `set` (o jogo decide — F8.09)', async () => {
    const h = harness({ at: 'menu.s1' });
    const a: Action = { do: 'startChapter', chapter: 'ep1', mode: 'replay', at: 'ep1.s11', set: { money: 7 } };
    const r = await runActions([a], h.ctx);
    expect(r.navigation).toEqual({
      kind: 'startChapter',
      chapter: 'ep1',
      mode: 'replay',
      at: 'ep1.s11',
      set: { money: 7 },
    });
    // os modos de antes: o pedido de sempre (sem `at`/`set`)
    const s = await runActions([{ do: 'startChapter', chapter: 'ep1', mode: 'start' }], harness({ at: 'menu.s1' }).ctx);
    expect(s.navigation).toEqual({ kind: 'startChapter', chapter: 'ep1', mode: 'start' });
  });

  // F8.04 (onda 2b): a janela acabou — `backlog`/`quit` ABREM (o jogo congela e o player trata; core-f8-title, dom-f8-title)
  it('menu backlog/quit: a F8.04 os abre (openMenu) e a lista segue', async () => {
    const h = harness();
    const r = await runActions(
      [
        { do: 'menu', menu: 'backlog' },
        { do: 'menu', menu: 'quit' },
        { do: 'setVar', name: 'money', op: 'set', value: '9' },
        { do: 'menu', menu: 'settings' },
      ],
      h.ctx,
    );
    expect(h.fake.calls.filter((c) => c[0] === 'openMenu')).toEqual([
      ['openMenu', 'backlog'],
      ['openMenu', 'quit'],
      ['openMenu', 'settings'],
    ]);
    expect(h.state.vars['money']).toBe(9);
    expect(r.failed).toBe(0);
    // o efeito dos menus de antes é o mesmo
    expect(menuEffect('pause')).toEqual({ kind: 'pause' });
    expect(menuEffect('save')).toEqual({ kind: 'overlay' });
    expect(menuEffect('quit')).toEqual({ kind: 'overlay' });
    expect(() => runMenuAction({ do: 'menu', menu: 'quit' }, { openMenu: () => undefined })).not.toThrow();
  });
});

describe('regras (`core/logic.ts`): dependências', () => {
  it('join é pura (só as variáveis); hasSave() depende do índice de saves (F8.04); as de passagem, da passagem (F8.14)', () => {
    const d = exprDeps('join(cards, ", ") == "a"');
    expect(d.always).toBe(false);
    expect([...d.vars]).toEqual(['cards']);
    expect(exprDeps('hasSave()')).toMatchObject({ always: false, saves: true });
    for (const src of ['here("ep1.s10")', 'times("ep1.s10") > 1', 'chosen("ep1.s10") == "x"'])
      expect(exprDeps(src), src).toMatchObject({ always: false, passage: true });
  });
});
