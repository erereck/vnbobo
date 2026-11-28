// @vitest-environment node
/**
 * Filtro do Slide no editor (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2/§3; `src/slide-filter/**`): o
 * comando grava `Slide.filter` CRU (não herdado), normaliza (faixas, padrões fora, vazio some), preset novo zera os
 * ajustes mas mantém escopo/intensidade; os alvos seguem o alcance "Aplicar a" (Só nesta fala, Daqui em diante,
 * Sequência toda, layout); "Aplicar a Todos" sem alcance = o capítulo; UMA entrada no Desfazer por mudança e a
 * coalescência por gesto; o resultado passa no validador do formato e o filtro NÃO passa para o vinculado. Sintético.
 */
import { resolveSlideFilter, type SlideId } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { normalizeSlideFilter, setSlideFilter } from '../src/slide-filter/command.ts';
import { applyToAllTargets, filterTargets, scopeSlides, shownValue } from '../src/slide-filter/model.ts';
import { docProblems } from './doc-fixture.ts';
import { run, strip, syntheticLines } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

const s = (n: number): SlideId => `c.s${n}`;
const sel = (id: SlideId, slides: SlideId[] = [id]) => ({ slide: id, slides });

describe('comando setSlideFilter', () => {
  it('preset novo grava só no slide CRU e o vinculado NÃO herda', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const r = run(doc, setSlideFilter, { slides: [s(1)], preset: 'memory' });
    expect(r.doc.slides[s(1)]?.filter).toEqual({ preset: 'memory' });
    expect(viewSlide(r.doc, s(1))?.filter).toEqual({ preset: 'memory' });
    expect(viewSlide(r.doc, s(2))?.filter).toBeUndefined();
    expect(resolveSlideFilter(viewSlide(r.doc, s(2))?.filter)).toBeNull();
  });

  it('preset novo zera os ajustes finos e mantém escopo e intensidade', () => {
    const doc = syntheticLines({ scenes: [{ lines: 2 }] });
    let d = run(doc, setSlideFilter, {
      slides: [s(1)],
      filter: { preset: 'night', intensity: 0.5, scope: 'all', brightness: 2 },
    }).doc;
    d = run(d, setSlideFilter, { slides: [s(1)], preset: 'horror' }).doc;
    expect(d.slides[s(1)]?.filter).toEqual({ preset: 'horror', intensity: 0.5, scope: 'all' });
  });

  it('patch/clear e normalização: faixas presas, padrões fora, vazio some', () => {
    expect(normalizeSlideFilter({ brightness: 9, hueRotate: -400, blur: 99, intensity: 1, scope: 'stage' })).toEqual({
      brightness: 3,
      hueRotate: -180,
      blur: 20,
    });
    expect(normalizeSlideFilter({ intensity: 1 })).toBeNull();
    const doc = syntheticLines({ scenes: [{ lines: 2 }] });
    let d = run(doc, setSlideFilter, { slides: [s(1)], patch: { sepia: 0.4 } }).doc;
    expect(d.slides[s(1)]?.filter).toEqual({ sepia: 0.4 });
    d = run(d, setSlideFilter, { slides: [s(1)], patch: { vignette: null } }).doc;
    expect(d.slides[s(1)]?.filter).toEqual({ sepia: 0.4, vignette: null });
    d = run(d, setSlideFilter, { slides: [s(1)], clear: ['sepia', 'vignette'] }).doc;
    expect(d.slides[s(1)]?.filter).toBeUndefined();
    d = run(d, setSlideFilter, { slides: [s(1)], preset: 'vhs' }).doc;
    d = run(d, setSlideFilter, { slides: [s(1)], filter: null }).doc;
    expect('filter' in (d.slides[s(1)] ?? {})).toBe(false);
  });

  it('o projeto continua válido (validador do formato) com todos os presets e camadas', () => {
    let doc = syntheticLines({ scenes: [{ lines: 3 }] });
    doc = run(doc, setSlideFilter, {
      slides: [s(1), s(2)],
      filter: {
        preset: 'vhs',
        intensity: 0.7,
        tint: { color: '#102030', amount: 0.3, blend: 'soft-light' },
        grain: { amount: 0.2, animated: true },
        scanlines: { amount: 0.3, spacing: 4 },
      },
    }).doc;
    expect(doc.slides[s(2)]?.filter?.preset).toBe('vhs');
    expect(docProblems(doc)).toEqual([]);
  });

  it('recusa layout e lista vazia', () => {
    const doc = syntheticLines({ scenes: [{ lines: 1 }] });
    expect(() => run(doc, setSlideFilter, { slides: [] })).toThrow();
    expect(() => run(doc, setSlideFilter, { slides: ['layout:fala'], preset: 'noir' })).toThrow(/layout/);
  });
});

describe('alvos pelo alcance "Aplicar a"', () => {
  // cena 1 = c.s1 (base) … c.s4; cena 2 = c.s5 (base) … c.s7
  const doc = syntheticLines({ scenes: [{ lines: 4 }, { lines: 3 }] });

  it('Só nesta fala / Daqui em diante / Sequência toda', () => {
    expect(strip(doc).slice(0, 7)).toEqual([s(1), s(2), s(3), s(4), s(5), s(6), s(7)]);
    expect(scopeSlides(doc, s(2), 'here')).toEqual([s(2)]);
    expect(scopeSlides(doc, s(2), 'forward')).toEqual([s(2), s(3), s(4)]);
    expect(scopeSlides(doc, s(3), 'all')).toEqual([s(1), s(2), s(3), s(4)]);
    expect(filterTargets(doc, sel(s(6)), 'all')).toEqual([s(5), s(6), s(7)]);
  });

  it('layout: todas as falas com o layout', () => {
    const t = scopeSlides(doc, s(2), 'layout');
    expect(t).toEqual(expect.arrayContaining([s(1), s(2), s(3), s(4), s(5), s(6), s(7)]));
  });

  it('multisseleção na faixa soma os alcances sem repetir', () => {
    expect(filterTargets(doc, sel(s(2), [s(2), s(6)]), 'forward')).toEqual([s(2), s(3), s(4), s(6), s(7)]);
  });

  it('Aplicar a Todos: o alcance num vinculado; "Só nesta fala" = o capítulo', () => {
    expect(applyToAllTargets(doc, s(5), 'all')).toEqual([s(5), s(6), s(7)]);
    const chapter = applyToAllTargets(doc, s(5), 'here');
    expect(chapter).toEqual(expect.arrayContaining([s(1), s(4), s(5), s(7)]));
  });

  it('shownValue: do slide, senão do preset, senão neutro', () => {
    expect(shownValue({ preset: 'night' }, 'brightness')).toBe(0.68);
    expect(shownValue({ preset: 'night', brightness: 1.2 }, 'brightness')).toBe(1.2);
    expect(shownValue(undefined, 'contrast')).toBe(1);
    expect(shownValue({ preset: 'noir', vignette: null }, 'vignette')).toBeNull();
  });
});

describe('Desfazer', () => {
  it('uma entrada por mudança; o gesto (coalescência) vira uma; desfazer volta ao sem filtro', () => {
    const store = createEditorStore({ newUlid: seqUlid(), idle: null });
    store.getState().open(syntheticLines({ scenes: [{ lines: 2 }] }));
    store.getState().select({ slide: s(1), slides: [s(1)], objects: [] });
    const st = () => store.getState();
    expect(st().dispatch(setSlideFilter, { slides: [s(1)], preset: 'dream' })).toBe(true);
    for (const v of [0.9, 0.7, 0.5])
      st().dispatch(
        setSlideFilter,
        { slides: [s(1)], patch: { intensity: v } },
        { coalesceKey: 'format:slideFilter.intensity' },
      );
    expect(st().doc?.slides[s(1)]?.filter).toEqual({ preset: 'dream', intensity: 0.5 });
    st().undo();
    expect(st().doc?.slides[s(1)]?.filter).toEqual({ preset: 'dream' });
    st().undo();
    expect(st().doc?.slides[s(1)]?.filter).toBeUndefined();
  });
});
