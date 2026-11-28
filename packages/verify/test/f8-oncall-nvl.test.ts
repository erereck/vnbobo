/**
 * F8 — fechamento da onda 2a (arquiteto de plantão), pedido da F8.03a-fix à F8.16: `object.underDialogue` não acusa
 * o que fica sob o painel de um layout NVL (tela cheia e translúcido por desenho — o objeto continua à vista). O
 * mesmo objeto sob a caixa de um layout ADV continua acusado. Projeto SINTÉTICO (ANA, coreto).
 */
import { describe, expect, it } from 'vitest';
import { verifyProject } from '../src/index.ts';
import { shape } from './build.ts';
import { buildVn, line, nvlLayout, talk } from './f5-build.ts';

function under(layout: 'fala' | 'nvl') {
  return buildVn(
    [
      {
        id: 'v',
        slides: [
          talk('v.s1', {
            layout,
            line: line('ana', 'Olha o coreto.'),
            objects: [shape('v.s1/2', { x: 300, y: 200, w: 200, h: 100 })],
          }),
        ],
      },
    ],
    layout === 'nvl' ? { layouts: [nvlLayout()] } : {},
  );
}

const codes = (layout: 'fala' | 'nvl'): string[] => {
  const b = under(layout);
  return verifyProject(b.project, b.sections)
    .issues.filter((i) => i.code === 'object.underDialogue')
    .map((i) => `${i.slideId} ${i.objectId}`);
};

describe('object.underDialogue × layout NVL (plantão 2a)', () => {
  it('sob o painel NVL: nenhum aviso', () => {
    expect(codes('nvl')).toEqual([]);
  });
  it('o objeto descido para a caixa de um layout ADV: acusado', () => {
    const b = under('fala');
    const obj = b.sections[0]?.slides[0]?.objects[0] as { y: number };
    obj.y = 400;
    const r = verifyProject(b.project, b.sections).issues.filter((i) => i.code === 'object.underDialogue');
    expect(r.map((i) => `${i.slideId} ${i.objectId}`)).toEqual(['v.s1 v.s1/2']);
  });
});
