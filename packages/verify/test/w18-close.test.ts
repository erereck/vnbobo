/**
 * W18 — fechamento (arquiteto de plantão): o pedido 3 do grupo editor ao verificador — `anim.triggerNotUi`, o gatilho
 * de sequência interativa ("Gatilho › Ao Clicar em") SEM "Recebe Toque" (`ui`) num slide "tocar em qualquer lugar":
 * o toque nele vira "qualquer lugar" e avança o slide (a animação nunca toca). Projetos SINTÉTICOS.
 */
import type { Slide, Timeline } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { VERIFY_CODES, verifyProject, type VerifyIssue } from '../src/index.ts';
import { build, button, go, shape, slide, type Built } from './build.ts';

const TAP = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' as const }] };

/** A sequência interativa disparada por `trigger` (anima o `a.s1/9`). */
const interactive = (trigger: string): Timeline => ({
  main: [],
  interactive: [
    {
      trigger,
      groups: [
        {
          trigger: 'click',
          effects: [
            {
              target: { object: 'a.s1/9' },
              class: 'entr',
              start: 'click',
              delay: 0,
              behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
            },
          ],
        },
      ],
    },
  ],
});

function project(s1: Partial<Slide>, player: Partial<Built['project']['player']> = {}, trigger = 'a.s1/3'): Built {
  const b = build([
    {
      id: 'a',
      slides: [
        slide('a.s1', {
          advance: TAP,
          objects: [shape('a.s1/3', { name: 'Baú' }), shape('a.s1/9', { name: 'Tesouro', hidden: true })],
          timeline: interactive(trigger),
          ...s1,
        }),
        slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
      ],
    },
  ]);
  Object.assign(b.project.player, player);
  return b;
}

const only = (b: Built): VerifyIssue[] =>
  verifyProject(b.project, b.sections).issues.filter((i) => i.code === 'anim.triggerNotUi');

describe('W18 fechamento — anim.triggerNotUi (gatilho sem "Recebe Toque" num slide de toque)', () => {
  it('catálogo: aviso', () => {
    expect(VERIFY_CODES['anim.triggerNotUi'].severity).toBe('warn');
  });

  it('o gatilho sem ui num slide "tocar em qualquer lugar" = aviso no objeto, com o nome dele', () => {
    const issues = only(project({}));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ slideId: 'a.s1', objectId: 'a.s1/3', severity: 'warn' });
    expect(issues[0]?.message).toContain('«Baú»');
    expect(issues[0]?.message).toContain('Recebe Toque');
  });

  it('controles: com "Recebe Toque" (no gatilho; o grupo-gatilho com ele), fora do toque em qualquer lugar ou com o toque desligado no projeto = nada', () => {
    const withUi = project({
      objects: [shape('a.s1/3', { name: 'Baú', ui: true }), shape('a.s1/9', { name: 'Tesouro', hidden: true })],
    });
    expect(only(withUi)).toEqual([]);
    // o GRUPO é o gatilho e tem "Recebe Toque" (o `ui` entre a folha tocada e o dono do clique — a regra do `hitTest`)
    const uiGroupTrigger = project(
      {
        objects: [
          {
            id: 'a.s1/5',
            name: 'Grupo',
            kind: 'group',
            x: 0,
            y: 0,
            w: 100,
            h: 100,
            ui: true,
            children: [shape('a.s1/3', { name: 'Baú' })],
          },
          shape('a.s1/9', { name: 'Tesouro', hidden: true }),
        ],
      },
      {},
      'a.s1/5',
    );
    expect(only(uiGroupTrigger)).toEqual([]);
    expect(only(project({ advance: { onClick: true } }))).toEqual([]);
    expect(only(project({}, { dialogueTapAdvance: false }))).toEqual([]);
    // gatilho transparente ao toque (`hit: 'none'`) não é deste código
    const transparent = project({
      objects: [shape('a.s1/3', { name: 'Baú', hit: 'none' }), shape('a.s1/9', { name: 'Tesouro', hidden: true })],
    });
    expect(only(transparent)).toEqual([]);
  });
});
