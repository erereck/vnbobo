/**
 * V08 — correção final (verificação independente, minor): a regra "a fala nova ESPERA o toque" (criada pela V08 para
 * as falas escritas depois de um PASSO de movimento, que copiavam o avanço automático e o Morph do passo) valia também
 * para a Fala v0 dos jogos importados: a Nova Fala a partir de uma fala que avança pelo botão ▶ ou sozinha (o fade de
 * 100–2.000 ms) trocava o avanço por "tocar em qualquer lugar" e APAGAVA a transição — contra a regra escrita (EDITOR
 * §12.2: a Nova Fala "copia bgm explícito, transition e advance").
 *
 * Agora a troca vale só depois de um PASSO (`isMotionStep`): com layout, o slide sem `line`; na Fala v0 (a caixa
 * herdada continua no passo), o que o "Novo passo de movimento" cria (vinculado, sem `line`, `cutscene` com Morph).
 * Projetos SINTÉTICOS (a fixture `vn`), nada dos jogos.
 */
import type { ShapeObject, Slide, SlideId, TextBody } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { newStep } from '../src/doc/commands/link.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { f5Problems, run, syntheticLines } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

const FADE: NonNullable<Slide['transition']> = { type: 'fade', ms: 2000, msSource: 'explicit' };

/** Projeto SEM layout no slide (Fala v0): a base com a caixa (`role: dialogue`) e o nome, com o avanço dado. */
function v0Doc(advance: Slide['advance'], transition?: Slide['transition']): EditorDoc {
  const doc = syntheticLines({ scenes: [{ lines: 1 }] });
  const raw = doc.slides['c.s1'] as Slide;
  const text = (t: string, role: 'dialogue' | 'speaker'): TextBody => ({
    insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: 't',
    wrap: true,
    autofit: 'none',
    paragraphs: [{ runs: [{ text: t, font: 'Arimo', size: 20, color: '#000000' }] }],
    role,
  });
  const box: ShapeObject = {
    id: 'c.s1/50',
    name: 'Caixa',
    kind: 'shape',
    x: 10,
    y: 400,
    w: 900,
    h: 120,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#FFFFFF' },
    text: text('Olá!', 'dialogue'),
  };
  const label: ShapeObject = { ...box, id: 'c.s1/51', name: 'Nome', y: 360, h: 40, text: text('Ana', 'speaker') };
  const { layout: _l, line: _ln, transition: _t, ...rest } = raw;
  const base: Slide = { ...rest, objects: [...raw.objects, box, label], advance };
  if (transition) base.transition = transition;
  return { ...doc, slides: { ...doc.slides, 'c.s1': base } };
}

function newLineAfter(doc: EditorDoc, after: SlideId, ulid = seqUlid()): { doc: EditorDoc; id: SlideId } {
  const r = run(doc, newLine, { after, mode: 'linked' }, {}, ulid);
  return { doc: r.doc, id: r.selection?.slide as SlideId };
}

describe('V08 (correção final) — Nova Fala na Fala v0: copia o avanço e a transição da fala de cima', () => {
  for (const [label, advance] of [
    ['avança sozinha (fade de 2 s, como os importados)', { onClick: false, afterMs: 0 }],
    ['avança sozinha sem tempo (só a transição)', { onClick: false }],
    ['avança pelo botão ▶ (sem tocar em qualquer lugar)', { onClick: false, afterMs: 2500 }],
  ] as [string, Slide['advance']][]) {
    it(`a fala de cima ${label}: a nova tem o MESMO avanço e a MESMA transição`, () => {
      const doc0 = v0Doc(advance, FADE);
      const { doc, id } = newLineAfter(doc0, 'c.s1');
      const made = doc.slides[id] as Slide;
      expect(made.inherits?.from).toBe('c.s1');
      expect(made.overrides?.['c.s1/50']?.text).toBeDefined();
      expect(made.advance).toEqual(advance);
      expect(made.transition).toEqual(FADE);
      expect(f5Problems(doc)).toEqual([]);
    });
  }

  it('a fala de cima espera o toque: a nova também (o avanço e a transição copiados)', () => {
    const tap: Slide['advance'] = { onClick: true };
    const { doc, id } = newLineAfter(v0Doc(tap, FADE), 'c.s1');
    expect(doc.slides[id]?.advance).toEqual(tap);
    expect(doc.slides[id]?.transition).toEqual(FADE);
  });

  it('depois de um PASSO de movimento na Fala v0: a fala nova espera o toque (o avanço e a transição da fala de cima, nada de Morph)', () => {
    const tap: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };
    const ulid = seqUlid();
    const doc0 = v0Doc(tap, FADE);
    const st = run(doc0, newStep, { after: 'c.s1' }, {}, ulid);
    const step = st.selection?.slide as SlideId;
    expect(st.doc.slides[step]?.transition?.type).toBe('morph');
    const { doc, id } = newLineAfter(st.doc, step, ulid);
    const made = doc.slides[id] as Slide;
    // (Fala v0: irmã da base do passo, com as sobrescritas dele copiadas — a regra da V02)
    expect(made.inherits?.from).toBe('c.s1');
    expect(made.advance).toEqual(tap);
    expect(made.transition).toEqual(FADE);
    expect(f5Problems(doc)).toEqual([]);
  });
});

describe('V08 (correção final) — Nova Fala com layout: a troca só depois de um passo', () => {
  it('uma fala com layout que avança sozinha: a nova copia o avanço e a transição (EDITOR §12.2)', () => {
    const doc0 = syntheticLines({ scenes: [{ lines: 3 }] });
    const auto: Slide['advance'] = { onClick: false, afterMs: 3000 };
    const doc1: EditorDoc = {
      ...doc0,
      slides: { ...doc0.slides, 'c.s2': { ...(doc0.slides['c.s2'] as Slide), advance: auto, transition: FADE } },
    };
    const { doc, id } = newLineAfter(doc1, 'c.s2');
    expect(doc.slides[id]?.line).toBeDefined();
    expect(doc.slides[id]?.advance).toEqual(auto);
    expect(doc.slides[id]?.transition).toEqual(FADE);
  });

  it('depois de um passo com layout: a fala nova espera o toque e não leva o Morph', () => {
    const ulid = seqUlid();
    const doc0 = syntheticLines({ scenes: [{ lines: 3 }] });
    const st = run(doc0, newStep, { after: 'c.s2' }, {}, ulid);
    const step = st.selection?.slide as SlideId;
    const { doc, id } = newLineAfter(st.doc, step, ulid);
    expect(doc.slides[id]?.advance).toEqual(doc0.slides['c.s2']?.advance);
    expect(doc.slides[id]?.transition?.type).not.toBe('morph');
  });
});
