/**
 * Depois da F8 (PE32) no render: o texto de CENA (documento, cartaz, quadro — `text.role` qualquer) com
 * `TextBody.readingScale` segue o TAMANHO DO TEXTO do jogador (`RenderContext.textScale`) como a fala: a mesma
 * escala, o mesmo reajuste sem transbordo (`fitSpeech`) e o mesmo `SlideView.setTextScale`. Sem o campo, ou com a
 * escala 1, o DOM de sempre. O REAJUSTE mede no DOM: em happy-dom não há layout e a escala pedida fica — a medida
 * (altura da letra ×1,5 e 0 transbordo em todas as escalas do player) foi feita no Edge (CONTRACT.md, PE32).
 * Repro SINTÉTICO: um "documento" de 20 pt.
 */
import { emptySlide, type Project, type ShapeObject, type Slide, type TextBody } from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import { renderSlide, type AssetResolver, type RenderContext, type SlideView } from '../src/index.ts';

const PROJECT = project as unknown as Project;
const assets: AssetResolver = { imageUrl: (r) => `/img/${r.asset}.png`, mediaUrl: (a) => `/media/${a}` };

let host: HTMLElement;
const views: SlideView[] = [];
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  for (const v of views.splice(0)) v.dispose();
  host.remove();
});

function mount(slide: Slide, extra: Partial<RenderContext> = {}): SlideView {
  const v = renderSlide(host, slide, { project: PROJECT, assets, mode: 'player', ...extra });
  views.push(v);
  return v;
}

const body = (text: string, extra: Partial<TextBody> = {}): TextBody => ({
  insets: { l: 0, t: 0, r: 0, b: 0 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text, font: 'Carlito', size: 20, color: '#202020' }] }],
  ...extra,
});

const doc = (id: string, text: TextBody): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x: 40,
  y: 40,
  w: 400,
  h: 200,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#F4EBD0' },
  text,
});

const slide = (): Slide => ({
  ...emptySlide('demo.p32'),
  objects: [
    doc('demo.p32/1', body('Carta: encontre-me no farol.', { readingScale: true })),
    doc('demo.p32/2', body('Placa fixa', {})),
    doc('demo.p32/3', body('Rótulo de dado', { role: 'data', readingScale: true })),
    doc('demo.p32/4', body('vertical', { readingScale: true, vert: 'vert' })),
    doc('demo.p32/5', body('falso', { readingScale: false })),
  ],
});

const sizes = (v: SlideView, id: string): string[] =>
  [...(v.get(id)?.el.querySelectorAll<HTMLElement>('.nv-text span') ?? [])]
    .map((s) => s.style.fontSize)
    .filter((x) => x !== '');

describe('PE32 — escala de leitura no texto do palco', () => {
  it('readingScale + escala 1,5: a letra de 20 pt vira 30 pt (qualquer papel, texto horizontal)', () => {
    const v = mount(slide(), { textScale: 1.5 });
    expect(sizes(v, 'demo.p32/1')).toEqual(['30px']);
    expect(sizes(v, 'demo.p32/3')).toEqual(['30px']);
    expect(sizes(v, 'demo.p32/2')).toEqual(['20px']); // sem o campo: fixo
    expect(sizes(v, 'demo.p32/4')).toEqual(['20px']); // vertical: fixo (como a fala)
    expect(sizes(v, 'demo.p32/5')).toEqual(['20px']); // false: fixo
  });

  it('sem o campo, ou com escala 1: o mesmo DOM de hoje', () => {
    const a = mount(slide());
    const html1 = a.root.innerHTML;
    const b = mount(slide(), { textScale: 1 });
    expect(b.root.innerHTML).toBe(html1);
    // o objeto SEM o campo, com escala 1,5, é idêntico ao montado sem escala
    const plain = mount({ ...emptySlide('demo.p32'), objects: [doc('demo.p32/2', body('Placa fixa'))] });
    const scaled = mount(
      { ...emptySlide('demo.p32'), objects: [doc('demo.p32/2', body('Placa fixa'))] },
      { textScale: 1.5 },
    );
    expect(scaled.get('demo.p32/2')?.el.innerHTML).toBe(plain.get('demo.p32/2')?.el.innerHTML);
  });

  it('setTextScale refaz só os textos com a escala (e volta ao de sempre em 1)', () => {
    const v = mount(slide());
    const before = v.get('demo.p32/1')?.el.innerHTML;
    expect(v.setTextScale?.(1.25)?.sort()).toEqual(['demo.p32/1', 'demo.p32/3']);
    expect(sizes(v, 'demo.p32/1')).toEqual(['25px']);
    expect(sizes(v, 'demo.p32/2')).toEqual(['20px']);
    expect(v.setTextScale?.(1)?.sort()).toEqual(['demo.p32/1', 'demo.p32/3']);
    expect(v.get('demo.p32/1')?.el.innerHTML).toBe(before);
  });
});
