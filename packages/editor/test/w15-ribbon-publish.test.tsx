// @vitest-environment happy-dom
/**
 * W15 (AC1, achado de produto): o "Publicar ▾" ficava SÓ ÍCONE em todas as larguras comuns de notebook — o grupo
 * "Verificar e Publicar" era o último dos 8 da guia Jogo e encolhia primeiro. Agora ele é o ÚLTIMO a encolher e os
 * dois itens nunca perdem o rótulo (`keepLabel`).
 */
import { describe, expect, it } from 'vitest';
import { stagePlan } from '../src/ribbon/adaptive.ts';
import { itemAtStage } from '../src/ribbon/Ribbon.tsx';
import { RIBBON_TABS } from '../src/ribbon/tabs.ts';

describe('Jogo › Verificar e Publicar com rótulo (W15)', () => {
  const game = RIBBON_TABS.find((t) => t.id === 'game');
  const check = game?.groups.find((g) => g.id === 'check');

  it('o grupo é o último a encolher e os dois itens guardam o rótulo', () => {
    expect(check?.collapseFirst).toBeLessThan(
      Math.min(...(game?.groups ?? []).filter((g) => g !== check).map((g) => g.collapseFirst ?? 0)),
    );
    expect(check?.items.map((i) => ('command' in i ? i.command : i.control))).toEqual([
      'game.verify',
      'game.publishMenu',
    ]);
    expect(check?.items.every((i) => i.keepLabel === true)).toBe(true);
  });

  it('keepLabel: pequeno na etapa 2, nunca só ícone; os outros viram só ícone', () => {
    const pub = check?.items[1];
    expect(pub && itemAtStage(pub, 0, true)).toEqual({ size: 'large', iconOnly: false });
    expect(pub && itemAtStage(pub, 2, true)).toEqual({ size: 'small', iconOnly: false });
    expect(itemAtStage({ command: 'x', size: 'large' }, 2, true)).toEqual({ size: 'small', iconOnly: true });
  });

  it('na falta de largura, os outros grupos encolhem antes (o de prioridade -2 fica como desenhado)', () => {
    // 8 grupos de 200 px (etapas 0/1/2) e o último (o check) com prioridade -2: só ele fica na etapa 0
    const widths = Array.from({ length: 8 }, () => [200, 150, 120]);
    const prio = [0, 0, 0, 0, 0, 0, 0, -2];
    const plan = stagePlan(widths, 1300, 76, prio);
    expect(plan.at(-1)).toBe(0);
    expect(plan.slice(0, -1).some((s) => s > 0)).toBe(true);
  });
});
