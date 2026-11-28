/**
 * PE34 (depois da F8) — `ReturnAction.else` no intérprete: com quadro na pilha, o `return` volta e o `else` é
 * ignorado; com a pilha VAZIA, o `else` roda NO LUGAR do `fallback` (no mesmo acumulador: a última navegação vence).
 * Projeto SINTÉTICO (`core-support.ts`). O repro de jogo (Ver → P2 → Índice → Voltar; chamar + retornar da pausa
 * desenhada) está em `pe34-screens.test.ts`.
 */
import type { Action } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { enterSlide, runActions } from '../src/core/index.ts';
import { harness } from './core-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;

describe('PE34 — return com reserva (else)', () => {
  it('pilha cheia: volta a quem chamou e ignora o else', async () => {
    const h = harness({ at: 'ep1.s10' });
    enterSlide(h.state, 'ep1.s14', h.index, 'call');
    expect(h.state.callStack).toHaveLength(1);
    const r = await runActions(
      [
        act({
          do: 'return',
          fallback: 'none',
          else: [
            { do: 'goto', slide: 'ep2.s20' },
            { do: 'menu', menu: 'title' },
          ],
        }),
      ],
      h.ctx,
    );
    expect(r.navigation).toEqual({ kind: 'slide', slide: 'ep1.s10', via: 'return' });
    expect(h.fake.calls.filter((c) => c[0] === 'openMenu')).toEqual([]);
  });

  it('pilha vazia: roda o else (goto) no lugar do fallback', async () => {
    const h = harness({ at: 'ep1.s10' });
    expect(h.state.callStack).toHaveLength(0);
    const r = await runActions(
      [act({ do: 'return', fallback: 'next', else: [{ do: 'goto', slide: 'ep2.s20' }] })],
      h.ctx,
    );
    expect(r.navigation).toEqual({ kind: 'slide', slide: 'ep2.s20', via: 'goto' });
  });

  it('pilha vazia: o else com menu title abre o título (sem navegação)', async () => {
    const h = harness({ at: 'ep1.s10' });
    const r = await runActions([act({ do: 'return', fallback: 'none', else: [{ do: 'menu', menu: 'title' }] })], h.ctx);
    expect(r.navigation).toBeNull();
    expect(h.fake.calls.filter((c) => c[0] === 'openMenu')).toEqual([['openMenu', 'title']]);
  });

  it('sem else: o fallback de antes (next / none)', async () => {
    let h = harness({ at: 'ep1.s10' });
    let r = await runActions([act({ do: 'return' })], h.ctx);
    expect(r.navigation).toEqual({ kind: 'slide', slide: 'ep1.s11', via: 'next' });
    h = harness({ at: 'ep1.s10' });
    r = await runActions([act({ do: 'return', fallback: 'none' })], h.ctx);
    expect(r.navigation).toBeNull();
  });

  it('else vazio = pilha vazia não faz nada (nem o fallback)', async () => {
    const h = harness({ at: 'ep1.s10' });
    const r = await runActions([act({ do: 'return', fallback: 'next', else: [] })], h.ctx);
    expect(r.navigation).toBeNull();
  });
});
