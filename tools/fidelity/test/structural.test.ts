/**
 * Camada de IMPORTAÇÃO (XML original × projeto) e expectativas do slide — dados sintéticos.
 */
import { describe, expect, it } from 'vitest';
import type { ImportWarning, Slide } from '@vnbobo/format';
import { effectNaturalDuration, RUNTIME_CONFIG } from '../../../packages/runtime/src/core/index.ts';
import { FALLBACK_TRANSITION_MS } from '../src/config.ts';
import { expectSlide, naturalDurationMs, pathDisplacement, transitionKind } from '../src/expect.ts';
import { dumpName, parseSlideXml } from '../src/ooxml.ts';
import { compareWithXml, xmlTransitionType } from '../src/structural.ts';
import { baseSlide, fadeIn, flyIn, motion, shape, SLIDE_XML } from './synthetic.ts';

const meta = { sldId: 256, index: 1, file: 'slide1.xml' };
const xml = parseSlideXml(SLIDE_XML, meta);

const codes = (slide: Slide, warnings: ImportWarning[] = []): string[] =>
  compareWithXml(slide, expectSlide(slide), xml, warnings).map((f) => f.code);

describe('leitura independente do OOXML', () => {
  it('formas com a caixa no slide (grupo com chOff/chExt), ocultas e efeitos', () => {
    expect(xml.shapes.map((s) => [s.spid, s.element, s.hidden, s.parent])).toEqual([
      [2, 'sp', false, null],
      [3, 'grpSp', false, null],
      [4, 'pic', true, 3],
    ]);
    expect(xml.shapes[0]?.world).toEqual({ x: 100, y: 50, w: 200, h: 100 });
    // filho do grupo escalado ×2: (50, 0) 50×50 no espaço dos filhos → (100, 0) 100×100 pt
    expect(xml.shapes[2]?.world).toEqual({ x: 100, y: 0, w: 100, h: 100 });
    expect(xml.effects).toEqual([
      {
        id: 5,
        cls: 'entr',
        presetId: 10,
        presetSubtype: 0,
        nodeType: 'withEffect',
        seq: 'main',
        group: 0,
        trigger: 'auto',
        delay: 250,
        target: { spid: 2 },
        behaviors: ['set:style.visibility', 'animEffect:in:fade'],
      },
    ]);
    expect(xml.transition).toEqual({ element: 'p:push', dir: 'u' });
    expect(xmlTransitionType(xml.transition)).toEqual({ type: 'push', dir: 'u' });
    expect(dumpName('ppt/slides/slide6.xml')).toBe('ppt__slides__slide6.xml');
  });

  it('slide importado igual ao XML: nenhum achado', () => {
    expect(codes(baseSlide())).toEqual([]);
  });

  it('objeto faltando, sobrando, oculto trocado e caixa longe', () => {
    const s = baseSlide();
    s.objects = s.objects.filter((o) => o.id !== 'c.s256/2');
    expect(codes(s)).toContain('import.objectMissing');
    const extra = baseSlide();
    extra.objects.push(shape('c.s256/9', 9, 0, 300, 50, 50));
    expect(codes(extra)).toEqual(['import.objectExtra']);
    const moved = baseSlide();
    (moved.objects[0] as { x: number }).x += 40;
    expect(codes(moved)).toEqual(['import.geometry']);
    const small = baseSlide();
    (small.objects[0] as { w: number }).w = 180; // −10 %: abaixo do limiar de tamanho (12 %), centro −10 pt
    expect(codes(small)).toEqual(['import.geometry']);
    const tiny = baseSlide();
    (tiny.objects[0] as { x: number }).x += 3; // 3 pt: abaixo de "grosseiramente errado"
    expect(codes(tiny)).toEqual([]);
    const shown = baseSlide();
    ((shown.objects[1] as { children: { hidden?: boolean }[] }).children[0] as { hidden?: boolean }).hidden = false;
    const f = compareWithXml(shown, expectSlide(shown), xml, []);
    expect(f.map((x) => [x.code, x.severity])).toEqual([['import.hidden', 'info']]);
  });

  it('removido COM aviso não é achado (nada é descartado em silêncio)', () => {
    const s = baseSlide();
    s.objects = s.objects.filter((o) => o.id !== 'c.s256/3');
    const w: ImportWarning = {
      code: 'cleanup.removed',
      severity: 'info',
      message: 'x',
      chapter: 'c',
      slideId: 'c.s256',
      objectId: 'c.s256/3',
    };
    // o filho (spid 4) do grupo removido também não conta
    expect(codes(s, [w])).toEqual([]);
    expect(codes(s)).toEqual(['import.objectMissing', 'import.objectMissing']);
  });

  it('efeito trocado, em outro alvo, em outro momento, faltando e sobrando', () => {
    const kind = baseSlide();
    kind.timeline = { main: [{ trigger: 'auto', effects: [{ ...flyIn('c.s256/2', 5), presetId: 10, delay: 250 }] }] };
    expect(codes(kind)).toEqual(['import.effectKind']);
    const target = baseSlide();
    target.timeline = { main: [{ trigger: 'auto', effects: [fadeIn('c.s256/3', 5)] }] };
    expect(codes(target)).toEqual(['import.effectTarget']);
    const late = baseSlide();
    late.timeline = { main: [{ trigger: 'auto', effects: [fadeIn('c.s256/2', 5, 1250)] }] };
    expect(codes(late)).toEqual(['import.effectTiming']);
    const click = baseSlide();
    click.timeline = { main: [{ trigger: 'click', effects: [fadeIn('c.s256/2', 5)] }] };
    expect(codes(click)).toEqual(['import.effectTiming']);
    const none = baseSlide();
    delete none.timeline;
    expect(codes(none)).toEqual(['import.effectMissing']);
    const more = baseSlide();
    more.timeline = { main: [{ trigger: 'auto', effects: [fadeIn('c.s256/2', 5), fadeIn('c.s256/2', 99)] }] };
    expect(codes(more)).toEqual(['import.effectExtra']);
    // efeito descartado COM aviso (data.cTn) não conta
    const w: ImportWarning = {
      code: 'anim.behaviorUnsupported',
      severity: 'warn',
      message: 'x',
      chapter: 'c',
      slideId: 'c.s256',
      data: { cTn: '5' },
    };
    expect(codes(none, [w])).toEqual([]);
  });

  it('transição trocada (tipo ou direção)', () => {
    const fade = baseSlide();
    fade.transition = { type: 'fade', ms: 500 };
    expect(codes(fade)).toEqual(['import.transition']);
    const dir = baseSlide();
    dir.transition = { type: 'push', ms: 500, dir: 'd' };
    expect(codes(dir)).toEqual(['import.transition']);
    const cut = baseSlide();
    delete cut.transition;
    expect(codes(cut)).toEqual(['import.transition']);
  });
});

describe('expectativas do slide importado', () => {
  it('canais por efeito: esmaecer, voar, caminho; janela e instante de aparecer', () => {
    const s = baseSlide();
    s.timeline = {
      main: [
        { trigger: 'auto', effects: [fadeIn('c.s256/2', 5, 250, 500)] },
        {
          trigger: 'click',
          effects: [flyIn('c.s256/4', 6, 800), motion('c.s256/2', 7, 'M 0 0 L 0.25 0.1 E', 100, 1000)],
        },
      ],
    };
    const e = expectSlide(s);
    expect(
      e.effects.map((x) => [x.group, x.trigger, x.channels.sort().join(','), x.start, x.end, x.visAt ?? null]),
    ).toEqual([
      ['main:0', 'auto', 'fade,vis', 250, 750, 250],
      ['main:1', 'click', 'move,vis', 0, 800, 0],
      ['main:1', 'click', 'move', 100, 1100, null],
    ]);
    expect(e.effects[2]?.path).toEqual({ dx: 240, dy: 54 });
    expect(e.byId.get('c.s256/4')?.world).toEqual({ x: 100, y: 0, w: 100, h: 100 });
    expect(e.byId.get('c.s256/4')?.parent).toBe('c.s256/3');
  });

  it('pathDisplacement: fim − início; caminho fechado não desloca', () => {
    expect(pathDisplacement('M 0 0 L 0.5 0.25')).toEqual({ dx: 0.5, dy: 0.25, closed: false });
    expect(pathDisplacement('M 0.1 0.1 C 0.2 0.2 0.3 0.3 0.4 0.1 Z')?.closed).toBe(true);
    expect(pathDisplacement('M 1.5E-6 0 L 0.25963 -0.03773')?.dx).toBeCloseTo(0.25963, 4);
  });

  it('transições: o que o player desenha e se é exata, aproximada ou esmaecer', () => {
    expect(transitionKind({ type: 'fade', ms: 300, throughBlack: true })).toMatchObject({
      kind: 'fadeBlack',
      fidelity: 'exata',
    });
    expect(transitionKind({ type: 'push', ms: 300, dir: 'u' })).toMatchObject({
      kind: 'push',
      fidelity: 'exata',
      ms: 300,
    });
    expect(transitionKind({ type: 'split', ms: 300, dir: 'in' })).toMatchObject({ fidelity: 'aproximada' });
    expect(transitionKind({ type: 'other', ms: 300, original: 'p14:vortex' })).toMatchObject({
      kind: 'fade',
      fidelity: 'esmaecer',
    });
    expect(transitionKind({ type: 'cut', ms: 0 })).toBeNull();
  });

  it('cópias de referências do runtime continuam iguais (duração natural, esmaecer mínimo)', () => {
    const behaviors = [
      ...flyIn('x', 1, 700).behaviors,
      {
        type: 'animEffect',
        transition: 'in',
        filter: 'fade',
        delay: 200,
        dur: 300,
        repeat: 2,
        autoReverse: true,
      } as const,
    ];
    expect(naturalDurationMs(behaviors)).toBe(effectNaturalDuration(behaviors));
    expect(naturalDurationMs(behaviors)).toBe(1400);
    expect(FALLBACK_TRANSITION_MS).toBe(RUNTIME_CONFIG.fallbackTransitionMs);
  });
});
