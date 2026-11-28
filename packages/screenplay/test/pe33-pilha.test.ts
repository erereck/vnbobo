/**
 * PE33 (ROTEIRO v0.6): `@escolha pilha=topo|centro|base` (vitrine) e `palco*.json > menu.pilha` → `ChoiceMenu.align`
 * (as opções VISÍVEIS se reempilham a partir do alto/pé no player) e a pilha inteira encostada no alto/pé da faixa.
 * Sem o atributo/chave: centrada, sem o campo (os mesmos bytes). Roteiro SINTÉTICO.
 */
import type { SceneObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type StageConfig } from '../src/index.ts';
import { SCREENPLAY_CONFIG } from '../src/constants.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const scene = (attrs: string): string =>
  `@cena um\n@fundo fundo_a\n> Para onde?\n@escolha ${attrs}\n  * Norte -> #n\n  * Sul -> #s se flag("sul")\n  * Leste -> #n\n#n\n> Norte.\n@junta\n#s\n> Sul.\n@junta\n> Fim.\n`;
const compile = (attrs: string, stage?: StageConfig): CompileResult =>
  compileScreenplay(
    miniInput({ 'um.vnr': scene(attrs) }, { aliases: ['fundo_a'], extra: stage ? { stage: [stage] } : {} }),
  );
const menuOf = (r: CompileResult): { slide: Slide; options: SceneObject[] } => {
  const slide = (r.sections.flatMap((s) => s.slides) as Slide[]).find((s) => s.choices) as Slide;
  const ids = slide.choices?.items ?? [];
  return { slide, options: ids.map((id) => slide.objects.find((o) => o.id === id) as SceneObject) };
};
const O = SCREENPLAY_CONFIG.options;

describe('PE33 — pilha do menu na faixa', () => {
  it('pilha=topo: align top e a 1ª opção no topo da faixa (a do núcleo e a de faixa=)', () => {
    const r = compile('pilha=topo');
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const m = menuOf(r);
    expect(m.slide.choices?.align).toBe('top');
    expect(m.options[0]?.y).toBeCloseTo(O.top, 6);
    const f = menuOf(compile('faixa=0%,46% pilha=topo'));
    expect(f.slide.choices?.align).toBe('top');
    expect(f.options[0]?.y).toBeCloseTo(0, 6);
  });

  it('pilha=base: align bottom e a última opção encostada no pé da faixa; centro = align center', () => {
    const m = menuOf(compile('pilha=base'));
    expect(m.slide.choices?.align).toBe('bottom');
    const last = m.options[m.options.length - 1] as SceneObject;
    expect(last.y + last.h).toBeCloseTo(O.bottom, 6);
    expect(menuOf(compile('pilha=centro')).slide.choices?.align).toBe('center');
  });

  it('palco menu.pilha vale para todo @escolha; pilha= da linha vence', () => {
    expect(menuOf(compile('', { menu: { pilha: 'topo' } })).slide.choices?.align).toBe('top');
    expect(menuOf(compile('pilha=base', { menu: { pilha: 'topo' } })).slide.choices?.align).toBe('bottom');
  });

  it('pilha desconhecida = erro na linha', () => {
    const r = compile('pilha=meio');
    expect(r.diagnostics.some((d) => d.severity === 'error' && d.message.includes('pilha='))).toBe(true);
  });

  it('sem pilha: centrada como antes, sem align (os mesmos bytes)', () => {
    const r = compile('');
    const m = menuOf(r);
    expect(m.slide.choices).toEqual({ items: m.slide.choices?.items, wrap: true });
    const total = 3 * O.height + 2 * O.gap;
    expect(m.options[0]?.y).toBeCloseTo((O.top + O.bottom) / 2 - total / 2, 6);
    expect(JSON.stringify(compile('', { menu: {} }).sections)).toBe(JSON.stringify(r.sections));
  });
});
