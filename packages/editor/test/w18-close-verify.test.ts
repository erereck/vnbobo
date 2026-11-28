// @vitest-environment node
/**
 * W18 — fechamento (arquiteto de plantão): a frase do painel Verificar Jogo para o achado novo do verificador pedido
 * pelo grupo editor (pedido 3) — o gatilho de sequência interativa sem "Recebe Toque" num slide "Ao tocar em qualquer
 * lugar" (`anim.triggerNotUi`). Pelo verificador de verdade (`verifyProject` → `findingsFrom`), sem jargão.
 */
import { describe, expect, it } from 'vitest';
import { checkProjectIntegrity, type Slide } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { FINDING_TEXT, findingsFrom, type Finding } from '../src/verify/findings.ts';
import { build, button, go, shape, slide, type Built } from '../../verify/test/build.ts';

const JARGON = /DECISOES|runtime|\bui\b|tapAnywhere|interactive|`|\$\.|\bgoto\b|\[\w+\]|«/;

function panel(b: Built): Finding[] {
  const r = verifyProject(b.project, b.sections, { scriptVars: { reads: [], writes: [] } });
  const integrity = checkProjectIntegrity(b.project, b.sections, { danglingSeverity: 'warning' });
  const ids = new Set(b.sections.flatMap((s) => s.slides.map((x) => x.id)));
  return findingsFrom(
    {
      issues: r.issues,
      integrity,
      chapters: [],
      slides: ids.size,
      missing: 0,
      ms: { build: 0, verify: 0, integrity: 0 },
    },
    (id) => ids.has(id),
    (id) => (ids.has(id) ? `Slide «${id}»` : undefined),
  );
}

function project(ui: boolean): Built {
  const timeline = {
    main: [],
    interactive: [
      {
        trigger: 'a.s1/3',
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
  } as unknown as NonNullable<Slide['timeline']>;
  return build([
    {
      id: 'a',
      slides: [
        slide('a.s1', {
          advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
          objects: [shape('a.s1/3', { name: 'Baú', ui }), shape('a.s1/9', { name: 'Tesouro', hidden: true })],
          timeline,
        }),
        slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
      ],
    },
  ]);
}

describe('W18 fechamento — painel Verificar: gatilho sem "Recebe Toque" num slide de toque (anim.triggerNotUi)', () => {
  it('um achado no objeto do gatilho, com frase própria (o nome do objeto e o que fazer), sem jargão', () => {
    const f = panel(project(false)).filter((x) => x.code === 'anim.triggerNotUi');
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ slide: 'a.s1', object: 'a.s1/3', level: 'warning' });
    expect(f[0]?.message).toBe(
      'Tocar em "Baú" avança o slide em vez de disparar a animação dele: este slide avança "Ao tocar em qualquer lugar". Selecione o objeto e ligue Jogo › Recebe Toque.',
    );
    expect(f[0]?.message).not.toMatch(JARGON);
    expect(FINDING_TEXT['anim.triggerNotUi'].help).not.toMatch(JARGON);
  });

  it('controle: com "Recebe Toque" no gatilho, nada', () => {
    expect(panel(project(true)).filter((x) => x.code === 'anim.triggerNotUi')).toEqual([]);
  });
});
