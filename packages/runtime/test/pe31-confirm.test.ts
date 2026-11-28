/**
 * PE31 (depois da F8) — o lado do INTÉRPRETE: `menu` `title`/`chapters` e `newGame` com `confirm: true` perguntam ao
 * jogo (`ActionHost.confirm`; no jogo, `GameUi.confirm`) antes; Sim = segue, Não = nada acontece, sem o método = segue
 * sem perguntar (como antes); nos outros menus o `confirm` é ignorado. Projeto SINTÉTICO (`core-support.ts`).
 */
import type { Action } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { confirmKindOf } from '../src/core/menu.ts';
import { runActions, type ActionHost } from '../src/core/index.ts';
import { fakeHost, harness, type FakeHost } from './core-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;

/** Host falso com `confirm` que responde `answer` e grava as perguntas. */
function asking(answer: boolean | 'never'): { fake: FakeHost; asked: string[] } {
  const fake = fakeHost();
  const asked: string[] = [];
  const host = fake.host as ActionHost;
  host.confirm = (req) => {
    asked.push(req.kind);
    return answer === 'never' ? new Promise<boolean>(() => undefined) : Promise.resolve(answer);
  };
  return { fake, asked };
}

const menus = (f: FakeHost) => f.calls.filter((c) => c[0] === 'openMenu').map((c) => c[1]);

describe('PE31 — confirmação no intérprete', () => {
  it('confirmKindOf: só title/chapters com confirm', () => {
    expect(confirmKindOf({ do: 'menu', menu: 'title', confirm: true })).toBe('title');
    expect(confirmKindOf({ do: 'menu', menu: 'chapters', confirm: true })).toBe('chapters');
    expect(confirmKindOf({ do: 'menu', menu: 'title' })).toBeNull();
    expect(confirmKindOf({ do: 'menu', menu: 'save', confirm: true })).toBeNull();
    expect(confirmKindOf({ do: 'menu', menu: 'pause', confirm: true })).toBeNull();
  });

  it('menu title com confirm: Sim abre, Não não abre nada', async () => {
    for (const [answer, opened] of [
      [true, ['title']],
      [false, []],
    ] as const) {
      const { fake, asked } = asking(answer);
      const h = harness({ host: fake });
      const r = await runActions([act({ do: 'menu', menu: 'title', confirm: true })], h.ctx);
      expect(asked).toEqual(['title']);
      expect(menus(fake)).toEqual(opened);
      expect(r.navigation).toBeNull();
      expect(r.failed).toBe(0);
    }
  });

  it('menu chapters com confirm: pergunta com o kind chapters', async () => {
    const { fake, asked } = asking(true);
    const h = harness({ host: fake });
    await runActions([act({ do: 'menu', menu: 'chapters', confirm: true })], h.ctx);
    expect(asked).toEqual(['chapters']);
    expect(menus(fake)).toEqual(['chapters']);
  });

  it('sem host.confirm (interface que não pergunta): segue sem perguntar, como antes', async () => {
    const h = harness();
    expect(h.fake.host.confirm).toBeUndefined();
    await runActions([act({ do: 'menu', menu: 'title', confirm: true })], h.ctx);
    expect(menus(h.fake)).toEqual(['title']);
    const r = await runActions([act({ do: 'newGame', confirm: true })], h.ctx);
    expect(r.navigation).toEqual({ kind: 'newGame' });
  });

  it('sem confirm (ou em outro menu): não pergunta', async () => {
    const { fake, asked } = asking(false);
    const h = harness({ host: fake });
    await runActions(
      [
        act({ do: 'menu', menu: 'title' }),
        act({ do: 'menu', menu: 'save', confirm: true }),
        act({ do: 'menu', menu: 'pause', confirm: true }),
      ],
      h.ctx,
    );
    expect(asked).toEqual([]);
    expect(menus(fake)).toEqual(['title', 'save', 'pause']);
    const r = await runActions([act({ do: 'newGame' })], h.ctx);
    expect(asked).toEqual([]);
    expect(r.navigation).toEqual({ kind: 'newGame' });
  });

  it('newGame com confirm: Sim = navegação newGame (com o capítulo); Não = nenhuma navegação', async () => {
    const yes = asking(true);
    let h = harness({ host: yes.fake });
    let r = await runActions([act({ do: 'newGame', chapter: 'ep2', confirm: true })], h.ctx);
    expect(yes.asked).toEqual(['newGame']);
    expect(r.navigation).toEqual({ kind: 'newGame', chapter: 'ep2' });
    const no = asking(false);
    h = harness({ host: no.fake });
    r = await runActions([act({ do: 'goto', slide: 'ep1.s11' }), act({ do: 'newGame', confirm: true })], h.ctx);
    expect(no.asked).toEqual(['newGame']);
    // Não: o newGame não acontece — a navegação acumulada antes dele fica (a lista segue como sem a ação)
    expect(r.navigation).toEqual({ kind: 'slide', slide: 'ep1.s11', via: 'goto' });
  });

  it('o slide sai com a pergunta aberta: nada acontece (abortado)', async () => {
    const { fake, asked } = asking('never');
    const listeners: (() => void)[] = [];
    const signal = {
      aborted: false,
      addEventListener: (_t: 'abort', l: () => void) => void listeners.push(l),
    };
    const h = harness({ host: fake, signal });
    const p = runActions([act({ do: 'menu', menu: 'title', confirm: true })], h.ctx);
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toEqual(['title']);
    signal.aborted = true;
    for (const l of listeners) l();
    const r = await p;
    expect(r.aborted).toBe(true);
    expect(menus(fake)).toEqual([]);
  });

  it('a interface falha: registrado, nada acontece', async () => {
    const fake = fakeHost();
    fake.host.confirm = () => Promise.reject(new Error('quebrou'));
    const h = harness({ host: fake });
    await runActions([act({ do: 'menu', menu: 'title', confirm: true })], h.ctx);
    expect(menus(fake)).toEqual([]);
    expect(fake.logs.some((l) => l.level === 'warn' && l.message.includes('confirmação falhou'))).toBe(true);
  });
});
