/**
 * A guarda do que o importador valida depois dos patches (W13 onda 1, arquiteto de plantão — PLANO_F6 §1.1 e o pedido
 * do fechamento da F5): um patch do editor com LÓGICA DA F6 num slide importado (`timers`, `watches`,
 * `advance.when`, condição de objeto) é APLICADO — antes caía com a mensagem da guarda da F6 e a reimportação de um
 * projeto "em migração" lançaria `ImportValidationError`; um patch com campo da F5 (`layout`) é RECUSADO com a
 * mensagem da F5 (o importador nunca gera esses campos e o editor não os grava como patch). Projeto SINTÉTICO.
 */
import { ENGINE_ACCEPT, emptyProject, type PatchFile, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { applyPatches, type ProjectDraft } from '../src/index.ts';
import { IMPORT_GUARD } from '../src/patches.ts';
import { fakeImportContext } from './support/context.ts';

function draft(): ProjectDraft {
  const slide = (n: number): Slide => ({
    id: `ep1.s${n}`,
    hidden: false,
    background: { type: 'none' },
    advance: { onClick: true },
    objects: [{ id: `ep1.s${n}/2`, name: 'Botao', kind: 'hotspot', x: 0, y: 0, w: 5, h: 5 }],
  });
  const project = emptyProject('t', 'T', 'ep1', 'ep1.s300');
  project.variables = [{ name: 'Placar', type: 'number', initial: 0, scope: 'series' }];
  return {
    project,
    sections: [{ format: 'novelo/1', chapter: 'ep1', section: 'main', slides: [slide(300), slide(301)] }],
  };
}

const file = (ops: PatchFile['patches'][number]['ops'], kind: 'slide' | 'object' = 'slide'): PatchFile => ({
  format: 'novelo-patches/1',
  patches: [
    {
      id: 'p1',
      description: 'patch do editor',
      target: kind === 'slide' ? { kind: 'slide', id: 'ep1.s300' } : { kind: 'object', id: 'ep1.s300/2' },
      ops,
    },
  ],
});

describe('guarda do importador depois dos patches (F6 aceita, F5 recusada)', () => {
  it('a constante: a F6 vem do ENGINE_ACCEPT (nunca um literal) e a F5 é recusada de propósito', () => {
    expect(IMPORT_GUARD).toEqual({ ...ENGINE_ACCEPT, f5: 'refuse' });
    expect(Object.isFrozen(IMPORT_GUARD)).toBe(true);
  });

  it('temporizador, regra, "Só deixar avançar quando…" e "Visível quando" com slideTime(): APLICADOS', () => {
    const d = draft();
    const ctx = fakeImportContext();
    const r = applyPatches(
      d,
      [
        file([
          {
            op: 'set',
            path: '/timers',
            value: [{ id: 't1', afterMs: 2000, actions: [{ do: 'goto', slide: 'ep1.s301' }] }],
          },
          { op: 'set', path: '/watches', value: [{ id: 'w1', when: 'Placar >= 3', actions: [{ do: 'next' }] }] },
          { op: 'set', path: '/advance/when', value: 'Placar >= 1' },
        ]),
        file([{ op: 'set', path: '/visibleWhen', value: 'slideTime() > 500' }], 'object'),
      ],
      () => undefined,
      ctx,
    );
    expect(r.map((x) => [x.id, x.status, x.detail])).toEqual([
      ['p1', 'applied', expect.any(String)],
      ['p1', 'applied', expect.any(String)],
    ]);
    const s = d.sections[0]!.slides[0]!;
    expect(s.timers?.[0]?.afterMs).toBe(2000);
    expect(s.watches?.[0]?.when).toBe('Placar >= 3');
    expect(s.advance.when).toBe('Placar >= 1');
    expect(s.objects[0]?.visibleWhen).toBe('slideTime() > 500');
  });

  it('campo da F5 num patch (layout): RECUSADO com a mensagem da F5 e o slide fica como estava', () => {
    const d = draft();
    const before = structuredClone(d.sections[0]!.slides[0]);
    const ctx = fakeImportContext();
    const r = applyPatches(d, [file([{ op: 'set', path: '/layout', value: 'fala' }])], () => undefined, ctx);
    expect(r[0]?.status).not.toBe('applied');
    expect(r[0]?.detail).toMatch(/F5|layout/);
    expect(d.sections[0]!.slides[0]).toEqual(before);
  });
});
