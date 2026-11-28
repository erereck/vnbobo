// @vitest-environment node
/**
 * V03 (correção final) — o AJUSTE da fala (`line.fit`) quando o texto MOSTRADO muda SEM digitar (docs/PLANO_F5.md
 * V03, "nunca deixa uma fala transbordando; o aviso fica só para o que nem o ajuste mínimo resolve"), com um MEDIDOR
 * FALSO determinístico (o do navegador desenha com o `@vnbobo/render`; aqui a altura sai da contagem de caracteres):
 * - layout INLINE ("Nome: fala"): trocar o falante para um nome comprido mede de novo e grava o ajuste na MESMA
 *   entrada (desfazer volta tudo);
 * - NVL: desligar a "Página nova" junta as páginas — as falas atingidas são medidas de novo e, o que nem o mínimo
 *   resolve, avisado com os slides;
 * - COLAR 30 falas numa cena NVL: a página cheia abre PÁGINA NOVA em vez de encolher o texto — 0 falas transbordando,
 *   1 entrada, desfazer = igual;
 * - o cursor do campo da fala depois de desfazer/refazer (`mapOffset`).
 */
import { describe, expect, it } from 'vitest';
import {
  emptyProject,
  type LineFit,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import type { EditorEnv } from '../src/app/env.tsx';
import { setLineMeta, setLineSpeaker } from '../src/doc/commands/speech.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { parseScript } from '../src/script/parse.ts';
import { applyPaste } from '../src/script/paste.overlay.tsx';
import { mapOffset } from '../src/speech/LineEditor.tsx';
import { measureLineFits, overflowingLines, refitLines, type FitMeasurer } from '../src/speech/fit.ts';
import { dispatchRefitting, overflowWarning, slidesPhrase } from '../src/speech/refit.ts';
import { innerTextHeight, SHRINK_STEPS } from '../src/text/measure.ts';
import { layoutModel } from '../templates/layouts.ts';
import { f5Problems } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

// ---------------------------------------------------------------------------
// Medidor falso: linhas = caracteres × largura da letra / largura útil; altura = linhas × entrelinha (com a escala)
// ---------------------------------------------------------------------------

const SIZE = 18;
const CHAR_W = 0.5;
const LEADING = 1.2;

function contentHeight(o: Pick<ShapeObject, 'w' | 'h' | 'geometry'>, body: TextBody): number {
  const s = body.fontScale ?? 1;
  const lsr = body.lineSpaceReduction ?? 0;
  const width = Math.max(1, o.w - body.insets.l - body.insets.r);
  const perLine = Math.max(1, Math.floor(width / (SIZE * CHAR_W * s)));
  let lines = 0;
  for (const p of body.paragraphs) {
    const text = p.runs.map((r) => r.text).join('');
    for (const part of text.split('\n')) lines += Math.max(1, Math.ceil(part.length / perLine));
  }
  return lines * SIZE * LEADING * s * (1 - lsr);
}

export const fakeMeasurer: FitMeasurer = {
  contentHeight,
  fit(o, body) {
    if (body.autofit !== 'normal') return null;
    const avail = innerTextHeight(o, body);
    let chosen = SHRINK_STEPS[SHRINK_STEPS.length - 1] as readonly [number, number];
    for (const step of SHRINK_STEPS) {
      if (contentHeight(o, { ...body, fontScale: step[0], lineSpaceReduction: step[1] }) <= avail + 0.5) {
        chosen = step;
        break;
      }
    }
    return { fontScale: chosen[0], lineSpaceReduction: chosen[1] };
  },
  dispose() {},
};

// ---------------------------------------------------------------------------
// Projeto SINTÉTICO: uma cena inline ("Nome: fala") e uma NVL (os modelos da V05)
// ---------------------------------------------------------------------------

const ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

function slide(id: SlideId, extra: Partial<Slide>): Slide {
  return {
    id,
    hidden: false,
    kind: 'dialogue',
    background: { type: 'none' },
    objects: [],
    advance: ADVANCE,
    bgm: null,
    ...extra,
  } as Slide;
}

const WORDS = 'era uma vez um reino distante onde as estrelas caíam devagar e os rios cantavam baixinho'.split(' ');
function long(n: number, seed = 0): string {
  let s = '';
  let i = seed;
  while (s.length < n) s += `${WORDS[i++ % WORDS.length]} `;
  return `${s.trim()}.`.slice(0, n);
}

/** `c.s1` inline (base) + `c.s2` (irmã); `c.s3` NVL (página) → `c.s4` → `c.s5` (encadeadas). */
function project(lines: { inline: string; nvl: readonly string[]; nvlClear?: readonly boolean[] }): EditorDoc {
  const lays = ['nome-fala', 'narracao'].map((l) => layoutModel(l)!.build(l));
  const slides: Slide[] = [
    slide('c.s1', { layout: 'nome-fala', line: { speaker: 'ana', runs: [{ text: 'Começo.' }] } }),
    slide('c.s2', { inherits: { from: 'c.s1' }, line: { speaker: 'ana', runs: [{ text: lines.inline }] } }),
    slide('c.s3', { layout: 'narracao', line: { speaker: 'ana', runs: [{ text: lines.nvl[0] ?? '' }], clear: true } }),
  ];
  lines.nvl.slice(1).forEach((t, i) => {
    const id = `c.s${4 + i}` as SlideId;
    const from = `c.s${3 + i}` as SlideId;
    slides.push(
      slide(id, {
        inherits: { from },
        line: { speaker: 'ana', runs: [{ text: t }], ...(lines.nvlClear?.[i + 1] ? { clear: true } : {}) },
      }),
    );
  });
  const p = {
    ...emptyProject('fit', 'Ajuste (sintético da V03)', 'c', 'c.s1'),
    characters: [
      { id: 'ana', name: 'Ana', color: '#D2486C' },
      { id: 'bart', name: 'Bartolomeu Augusto Ferreira', color: '#2F6FDB' },
    ],
    layouts: lays,
    chapters: [
      {
        id: 'c',
        title: 'C',
        start: 'c.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  } as unknown as Project;
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  return createDoc(p, [file]);
}

function envOf(doc: EditorDoc): EditorEnv {
  const store = createEditorStore({ newUlid: seqUlid(1_800_000_000_000), idle: null });
  store.getState().open(doc, 'teste');
  return { store, source: null, assets: null };
}

const scale = (f: LineFit | null | undefined): number => f?.fontScale ?? 1;

describe('o ajuste refeito quando o texto MOSTRADO muda sem digitar', () => {
  it('inline: trocar o falante para um nome comprido mede de novo, na MESMA entrada (desfazer volta tudo)', () => {
    // o texto que cabe com "Ana: " e não com "Bartolomeu Augusto Ferreira: " (o medidor falso: ~46 letras por linha)
    let text = '';
    for (let n = 60; n < 400; n += 2) {
      const d = project({ inline: long(n), nvl: ['x'] });
      const a = measureLineFits(d, 'c.s2', undefined, fakeMeasurer).fits['c.s2'];
      if (a === null) text = long(n);
    }
    const doc0 = project({ inline: text, nvl: ['x'] });
    expect(measureLineFits(doc0, 'c.s2', undefined, fakeMeasurer).fits['c.s2']).toBeNull();
    const env = envOf(doc0);
    const st = env.store.getState;
    const entries0 = st().history.past.length;
    expect(
      dispatchRefitting(env, setLineSpeaker, { slides: ['c.s2'], character: 'bart' }, ['c.s2'], fakeMeasurer),
    ).toBe(true);
    const line = st().doc!.slides['c.s2']!.line!;
    expect(line.speaker).toBe('bart');
    expect(scale(line.fit)).toBeLessThan(1);
    // nada transborda com o ajuste gravado; o falante e o ajuste numa entrada
    expect(overflowingLines(st().doc!, ['c.s2'], fakeMeasurer)).toEqual([]);
    expect(st().history.past.length - entries0).toBe(1);
    st().undo();
    expect(st().doc!.slides['c.s2']).toEqual(doc0.slides['c.s2']);
    // e de volta à Ana: o ajuste sai (cabe sem)
    st().redo();
    dispatchRefitting(env, setLineSpeaker, { slides: ['c.s2'], character: 'ana' }, ['c.s2'], fakeMeasurer);
    expect(st().doc!.slides['c.s2']!.line!.fit).toBeUndefined();
    expect(f5Problems(st().doc!)).toEqual([]);
  });

  it('"???" no inline muda o nome mostrado: medido de novo (o que já cabia continua sem ajuste)', () => {
    const doc0 = project({ inline: long(120), nvl: ['x'] });
    const env = envOf(doc0);
    dispatchRefitting(env, setLineMeta, { slides: ['c.s2'], name: '???' }, ['c.s2'], fakeMeasurer);
    expect(env.store.getState().doc!.slides['c.s2']!.line!.name).toBe('???');
    expect(overflowingLines(env.store.getState().doc!, ['c.s2'], fakeMeasurer)).toEqual([]);
  });

  it('NVL: desligar a "Página nova" junta as páginas — as falas atingidas medidas de novo; o mínimo que não resolve, avisado', () => {
    const doc0 = project({
      nvl: [long(420, 1), long(420, 2), long(420, 3)],
      nvlClear: [true, true, false],
      inline: 'x',
    });
    // cada página cabe (com ajuste ou sem) — a 3ª acumula a 2ª
    const before = refitLines(doc0, ['c.s3', 'c.s4', 'c.s5'], fakeMeasurer);
    const fixed = createDoc(doc0.project, [
      {
        format: 'novelo/1',
        chapter: 'c',
        section: 'main',
        slides: orderedSlideIds(doc0.project).map((id) => {
          const s = doc0.slides[id]!;
          const f = before.fits[id];
          return f === undefined || !s.line ? s : { ...s, line: { ...s.line, ...(f ? { fit: f } : {}) } };
        }),
      },
    ]);
    expect(overflowingLines(fixed, ['c.s3', 'c.s4', 'c.s5'], fakeMeasurer)).toEqual([]);
    const env = envOf(fixed);
    const st = env.store.getState;
    const entries0 = st().history.past.length;
    dispatchRefitting(env, setLineMeta, { slides: ['c.s4'], clear: false }, ['c.s4'], fakeMeasurer);
    const d = st().doc!;
    expect(d.slides['c.s4']!.line!.clear).toBeUndefined();
    // a 4ª e a 5ª mostram mais texto: o ajuste delas encolheu (a 5ª: as 3 falas)
    expect(scale(d.slides['c.s5']!.line!.fit)).toBeLessThan(scale(fixed.slides['c.s5']!.line!.fit));
    expect(st().history.past.length - entries0).toBe(1);
    // o que o mínimo não resolve fica avisado (com os slides), nunca calado
    const still = overflowingLines(d, ['c.s4', 'c.s5'], fakeMeasurer);
    if (still.length) {
      expect(st().messages.at(-1)?.text).toContain('não cabe');
      expect(st().messages.at(-1)?.text).toContain('Página nova');
    }
    st().undo();
    expect(st().doc!.slides).toEqual(fixed.slides);
  });
});

describe('colar numa cena NVL: a página cheia abre PÁGINA NOVA', () => {
  it('30 falas: 0 transbordando, páginas novas, nenhuma fala a menos de 100 % numa página de várias, 1 entrada', () => {
    const doc0 = project({ nvl: ['Começo da narração.'], inline: 'x' });
    const env = envOf(doc0);
    const st = env.store.getState;
    const text = Array.from(
      { length: 30 },
      (_, i) =>
        `${i % 2 ? 'Ana' : 'Bartolomeu Augusto Ferreira'}: esta é a fala ${i + 1} da página de narração, com um texto de tamanho comum.`,
    ).join('\n');
    const parse = parseScript({ text, names: ['Ana', 'Bartolomeu Augusto Ferreira'] });
    const entries0 = st().history.past.length;
    expect(applyPaste(env, { text, after: 'c.s3' }, parse, new Map(), 'previous', fakeMeasurer)).toBe(true);
    const d = st().doc!;
    const order = orderedSlideIds(d.project);
    const made = order.slice(order.indexOf('c.s3') + 1, order.indexOf('c.s3') + 31);
    expect(made).toHaveLength(30);
    expect(st().history.past.length - entries0).toBe(1);
    expect(overflowingLines(d, made, fakeMeasurer)).toEqual([]);
    const pages = made.filter((id) => d.slides[id]?.line?.clear);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    // numa página de várias falas o texto não encolhe: a mais nova cabe sem ajuste (só uma fala SOZINHA pode encolher)
    for (const id of made) {
      const l = d.slides[id]!.line!;
      if (!l.clear && l.fit) throw new Error(`${id}: página de várias falas encolhida a ${l.fit.fontScale}`);
    }
    expect(st().messages.at(-1)?.text).toMatch(/páginas novas/);
    expect(f5Problems(d)).toEqual([]);
    st().undo();
    expect(st().doc!.slides).toEqual(doc0.slides);
    expect(st().doc!.project).toEqual(doc0.project);
  });

  it('a fala comprida demais sozinha: o ajuste encolhe e, se nem o mínimo resolve, o aviso diz o slide', () => {
    const doc0 = project({ nvl: ['Começo.'], inline: 'x' });
    const env = envOf(doc0);
    const text = `Ana: ${long(40000)}\nAna: curta.`;
    const parse = parseScript({ text, names: ['Ana'] });
    applyPaste(env, { text, after: 'c.s3' }, parse, new Map(), 'previous', fakeMeasurer);
    const d = env.store.getState().doc!;
    const order = orderedSlideIds(d.project);
    const [big, small] = order.slice(order.indexOf('c.s3') + 1);
    expect(d.slides[big!]!.line!.clear).toBe(true);
    expect(d.slides[small!]!.line!.clear).toBe(true);
    expect(scale(d.slides[big!]!.line!.fit)).toBe(SHRINK_STEPS[SHRINK_STEPS.length - 1]![0]);
    const msg = env.store.getState().messages.at(-1)?.text ?? '';
    expect(msg).toContain('não cabe');
    expect(msg).toContain(slidesPhrase(d, [big!]));
  });
});

describe('frases e cursor', () => {
  it('a lista dos slides do aviso', () => {
    const d = project({ nvl: ['a', 'b', 'c'], inline: 'x' });
    expect(slidesPhrase(d, ['c.s2'])).toBe('slide 2');
    expect(slidesPhrase(d, ['c.s2', 'c.s4', 'c.s5'])).toBe('slides 2, 4 e 5');
    expect(overflowWarning(d, ['c.s2'])).toMatch(/^A fala do slide 2 não cabe/);
    expect(overflowWarning(d, ['c.s4', 'c.s5'], true)).toMatch(/As falas do slides 4 e 5 não cabem.*Página nova/);
  });

  it('mapOffset: o cursor no FIM do trecho que voltou (Ctrl+Y) e junto com o resto', () => {
    // refazer " AAA" com o cursor no fim → fim do texto novo
    expect(mapOffset('Oi', 'Oi AAA', 2)).toBe(6);
    // desfazer com o cursor no fim → fim do texto que ficou
    expect(mapOffset('Oi AAA', 'Oi', 6)).toBe(2);
    // antes da mudança: fica
    expect(mapOffset('abc def', 'abc XYZ def', 1)).toBe(1);
    // depois da mudança: anda junto
    expect(mapOffset('abc def', 'abc XYZ def', 6)).toBe(10);
    // dentro do trecho trocado: vai para o fim do novo
    expect(mapOffset('abc def ghi', 'abc Q ghi', 5)).toBe(5);
  });
});
