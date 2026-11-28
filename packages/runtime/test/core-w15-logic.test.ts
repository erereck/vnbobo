/**
 * W15 (F7): as funções embutidas novas da linguagem (`left`/`slice` — o ⌫ do Teclado de senha) são PURAS para as
 * regras "Quando…" (`exprDeps`): dependem só das variáveis citadas. E a guarda contra esquecimento: TODA função
 * embutida do formato (`BUILTIN_FUNCTIONS`), menos `rand`, é pura aqui — uma função nova no formato que não entrar na
 * lista do runtime faria a regra rodar a cada mudança (`always`), calada.
 */
import { BUILTIN_FUNCTIONS, contextFromRecord, evalExpr } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { runActions } from '../src/core/index.ts';
import { exprDeps } from '../src/core/logic.ts';
import { actions, harness } from './core-support.ts';

describe('W15 — left/slice nas dependências das regras', () => {
  it('`left(senha, len(senha) - 1) == ""` depende só de `senha`', () => {
    const d = exprDeps('left(senha, len(senha) - 1) == ""');
    expect(d.always).toBe(false);
    expect([...d.vars]).toEqual(['senha']);
    expect(exprDeps('slice(nome, 0, -1) != ""').always).toBe(false);
  });

  it('toda função embutida do formato (menos rand) é pura para o runtime', () => {
    const impure = Object.keys(BUILTIN_FUNCTIONS)
      .filter((f) => f !== 'rand')
      .filter((f) => exprDeps(`${f}(x)`).always);
    expect(impure).toEqual([]);
  });

  it('o ⌫ avalia como o Teclado de senha usa (o formato e o runtime são o mesmo avaliador)', () => {
    const v = (s: string): unknown => evalExpr('left(v, len(v) - 1)', contextFromRecord({ v: s }));
    expect(v('1234')).toBe('123');
    expect(v('')).toBe('');
  });

  it('o runtime roda as teclas do Teclado de senha: 1, 2, 3, ⌫ → "12"; ⌫ no vazio não muda nada nem falha', async () => {
    const h = harness();
    const digit = (d: string) =>
      ({ do: 'setVar', name: 'name', op: 'set', value: `name + "${d}"`, when: 'len(name) < 4' }) as const;
    // a ação do ⌫ que o editor gera (`backspaceAction`, src/components/keypad/model.ts)
    const back = {
      do: 'setVar',
      name: 'name',
      op: 'set',
      value: 'left(name, len(name) - 1)',
      when: 'len(name) > 0',
    } as const;
    const clear = { do: 'setVar', name: 'name', op: 'set', value: '""' } as const;
    let r = await runActions(actions(clear, digit('1'), digit('2'), digit('3'), back), h.ctx);
    expect(r.failed).toBe(0);
    expect(h.state.vars['name']).toBe('12');
    r = await runActions(actions(back, back, back), h.ctx);
    expect(r.failed).toBe(0);
    expect(h.state.vars['name']).toBe('');
  });
});
