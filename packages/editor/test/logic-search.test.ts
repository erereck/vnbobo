// @vitest-environment happy-dom
/**
 * L06 — Pesquisar comandos com as PALAVRAS DO USUÁRIO (PLANO_F6 §1.2 e L06 (k)): "regra", "se", "quando", "esconder
 * slide", "minigame" acham os comandos da L06 entre os 3 primeiros (com a guia Desenvolvedor desligada, como o amigo
 * usa); os comandos reais substituem os planejados da L01 (mesmo ID, sem "em breve"); e o painel F2 da prévia mostra o
 * que está esperando e os temporizadores (`logicDevRows`), com um jogo do runtime falso (estado e slide).
 */
import type { Game } from '@vnbobo/runtime';
import { describe, expect, it } from 'vitest';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { PREVIEW_HOOK_DEFS } from '../src/preview/hooks.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { logicDevRows } from '../src/logic/debug.preview.ts';
import { initialWorld, previewWorld } from '../src/logic/evaluate.ts';
import { logicDoc } from './logic-support.ts';

const L06 = new Set([
  'game.slideRules',
  'game.chapterRules',
  'slide.showWhen',
  'game.slideModule',
  'logic.objectConditions',
]);

describe('Pesquisar comandos (§1.2): as palavras do usuário acham a L06 entre os 3 primeiros', () => {
  const registry = createRegistry();
  const index = buildSearchIndex(registry, createControlRegistry());
  const cases: [string, string][] = [
    ['regra', 'game.slideRules'],
    ['regras', 'game.slideRules'],
    ['se', 'game.slideRules'],
    ['quando', 'game.slideRules'],
    ['condição', 'game.slideRules'],
    ['esconder slide', 'slide.showWhen'],
    ['pular slide', 'slide.showWhen'],
    ['minigame', 'game.slideModule'],
    ['resultado', 'game.slideModule'],
    ['game over', 'game.chapterRules'],
    ['visível', 'logic.objectConditions'],
  ];
  for (const [q, id] of cases) {
    it(`"${q}" → ${id}`, () => {
      const top = searchEntries(index, q, 3, { developer: false }).map((e) => e.id);
      expect(top, `${q}: ${top.join(', ')}`).toContain(id);
    });
  }
  it('os comandos REAIS (sem "em breve") com os IDs planejados', () => {
    for (const id of L06) {
      const c = registry.get(id);
      expect(c, id).toBeTruthy();
      expect(c?.pending, id).toBeUndefined();
    }
  });
  it('o gancho do F2 está recolhido (seção "Regras")', () => {
    expect(PREVIEW_HOOK_DEFS.map((d) => d.id)).toContain('logic.rules');
  });
});

describe('painel F2 da prévia: "esperando…", "disparou", temporizadores, o que a sequência pula', () => {
  const doc = logicDoc({ tables: true });
  /** Um "jogo" com o estado de Novo Jogo no slide pedido (o painel só lê `state` e `slide`). */
  const game = (slide: string, vars: Record<string, unknown> = {}): Game => {
    const w = initialWorld(doc, slide);
    return { state: { ...w.state, vars: { ...w.state.vars, ...vars } }, slide: w.slide } as unknown as Game;
  };

  it('regra do slide falsa: "esperando Placar ≥ 3 — agora 2"; verdadeira: "verdadeira"; a do capítulo também', () => {
    const rows = logicDevRows({ doc, game: game('jogo.s3', { Placar: 2 }) }, []);
    expect(rows).toContainEqual({
      id: 'slide.w1',
      label: 'esperando Placar ≥ 3 (slide)',
      value: 'agora 2',
      tone: 'warning',
    });
    expect(rows).toContainEqual({
      id: 'capítulo.cw1',
      label: 'esperando Vida ≤ 0 (capítulo)',
      value: 'agora 3',
      tone: 'warning',
    });
    expect(rows.find((r) => r.id === 'slide.w2')?.label).toBe('✦ Quando Vida mudar (slide)');
    const ok = logicDevRows({ doc, game: game('jogo.s3', { Placar: 3 }) }, [
      'Quando Placar ≥ 3: Ir para: Bônus (slide 5)',
    ]);
    expect(ok[0]).toEqual({
      id: 'fired.0',
      label: 'disparou: Quando Placar ≥ 3: Ir para: Bônus (slide 5)',
      tone: 'success',
    });
    expect(ok).toContainEqual({
      id: 'slide.w1',
      label: '✦ Quando Placar ≥ 3 (slide)',
      value: 'verdadeira',
      tone: 'success',
    });
  });

  it('prévia aberta mas o jogo ainda não começou (o runtime lança em `state`): nada quebra, valem os iniciais', () => {
    const notYet = {
      get state(): never {
        throw new Error('jogo ainda não começou');
      },
      slide: null,
    } as unknown as Game;
    expect(previewWorld(notYet)).toBeNull();
    expect(logicDevRows({ doc, game: notYet }, ['x'])).toEqual([
      { id: 'fired.0', label: 'disparou: x', tone: 'success' },
    ]);
    const throwsSlide = {
      get slide(): never {
        throw new Error('jogo ainda não começou');
      },
    } as unknown as Game;
    expect(previewWorld(throwsSlide)).toBeNull();
  });

  it('o gancho da prévia: o anúncio de DISPARO do runtime (`GameEvent trigger`) vira "disparou: <frase>"; espera não', () => {
    const def = PREVIEW_HOOK_DEFS.find((d) => d.id === 'logic.rules')!;
    let refreshed = 0;
    const session = def.start!({
      doc,
      project: doc.project,
      read: null,
      game: game('jogo.s3', { Placar: 3 }),
      refreshDev: () => void refreshed++,
      log: () => undefined,
    })!;
    try {
      const fire = (e: Record<string, unknown>) => session.onEvent?.({ type: 'trigger', ...e } as never);
      fire({ id: 'w1', kind: 'watch', owner: 'slide', ownerId: 'jogo.s3', fired: true });
      fire({ id: 'cw1', kind: 'watch', owner: 'chapter', ownerId: 'jogo', fired: false, waiting: 'Vida <= 0' });
      fire({ id: 'cw1', kind: 'watch', owner: 'chapter', ownerId: 'jogo', fired: true });
      const rows = session.devSection!.rows();
      expect(rows.filter((r) => r.id.startsWith('fired.')).map((r) => r.label)).toEqual([
        'disparou: Quando Vida ≤ 0: Fim de jogo: Falhou (slide 6)',
        'disparou: Quando Placar ≥ 3: Ir para: Bônus (slide 5)',
      ]);
      expect(session.devSection!.title).toBe('Regras');
    } finally {
      session.dispose?.();
    }
  });

  it('Só deixar avançar quando…, os temporizadores do slide e o slide que a sequência pula agora', () => {
    const hub = logicDevRows({ doc, game: game('jogo.s1') }, []);
    expect(hub.find((r) => r.id === 'advance.when')).toMatchObject({
      label: 'esperando visitou Lugar A (slide 2) e Lugar B (slide 3) para avançar',
      tone: 'warning',
    });
    const qte = logicDevRows({ doc, game: game('jogo.s4') }, []);
    expect(qte.filter((r) => r.id.startsWith('timer.')).map((r) => r.label)).toEqual([
      '⏱ Após 3 s: Ir para: Falhou (slide 6)',
      '⏱ A cada 1 s (se slideTime() < 2500): Mensagem: "Rápido!"',
    ]);
    // de jogo.s4, o próximo é jogo.s5 ("Mostrar na sequência só quando Placar ≥ 3")
    expect(qte.find((r) => r.id === 'skip.jogo.s5')).toMatchObject({
      value: 'pulado na sequência — Placar ≥ 3 ainda é falsa',
      tone: 'warning',
    });
    const shown = logicDevRows({ doc, game: game('jogo.s4', { Placar: 5 }) }, []);
    expect(shown.find((r) => r.id === 'skip.jogo.s5')?.value).toBe('aparece na sequência');
  });
});
