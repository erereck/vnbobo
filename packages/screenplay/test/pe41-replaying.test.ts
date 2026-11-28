/**
 * PE41 (ROTEIRO v0.7): o predicado `replaying()` do formato (uma revisita está rodando) nas condições do roteiro —
 * `@se replaying()`, `se replaying()` num objeto e `!replaying()` — compila sem aviso e chega ao projeto como escrito.
 * Roteiro SINTÉTICO.
 */
import type { Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay } from '../src/index.ts';
import { formatProblems, miniInput } from './support.ts';

describe('PE41 — replaying() no roteiro', () => {
  it('@se replaying() e se !replaying() compilam sem aviso nem erro', () => {
    const r = compileScreenplay(
      miniInput(
        {
          'a.vnr': [
            '@cena a',
            '@fundo fundo_a',
            '> Começo.',
            '@se replaying()',
            '> Só na revisita.',
            '@senao',
            '@flag viu_a',
            '> Só na campanha.',
            '@fim',
            '@botao "Revisitar" em=40%,40%,20%,12% acao=menu:titulo como=rev se !replaying()',
            '@clique botoes',
          ].join('\n'),
        },
        { aliases: ['fundo_a'] },
      ),
    );
    expect(r.diagnostics).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const slides = r.sections.flatMap((s) => s.slides) as Slide[];
    const json = JSON.stringify(slides);
    expect(json).toContain('replaying()');
    const btn = slides.flatMap((s) => s.objects).find((o) => o.name === 'rev');
    expect(btn?.visibleWhen).toBe('!replaying()');
  });
});
