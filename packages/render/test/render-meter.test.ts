/**
 * L02 (F6, marco 1b) no render — critério (e): `control meter` (Contador/Barra) nos 4 sentidos, com segmentos, com
 * `max ≤ min` e sem avaliador; `imageExpr` ("Trocar imagem conforme…": válida, inválida, asset que não existe,
 * `null`, precedência sobre a imagem do mundo); o Campo de Texto com itálico/sublinhado do `style` (pendência do
 * E14). O jogo responde as expressões pelo `RenderContext.interpolate` (o modelo `{expr}` — ver `exprText`).
 * Fixtures SINTÉTICAS.
 */
import {
  compileExpr,
  emptySlide,
  interpolate,
  type ControlObject,
  type ImageObject,
  type MeterControl,
  type Project,
  type Slide,
} from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import { renderSlide, type AssetResolver, type RenderContext, type SlideView } from '../src/index.ts';
import { exprAsset, exprNumber, meterClip, meterFraction } from '../src/node.ts';

const A = '0123456789abcdef';
const B = 'fedcba9876543210';
const PROJECT = {
  ...(project as unknown as Project),
  assets: {
    [A]: { kind: 'image', mime: 'image/png', file: `assets/${A}.png`, bytes: 1, originalName: 'a.png', origin: [] },
    [B]: { kind: 'image', mime: 'image/png', file: `assets/${B}.png`, bytes: 1, originalName: 'b.png', origin: [] },
  },
} as unknown as Project;
const assets: AssetResolver = { imageUrl: (r) => `/img/${r.asset}.png`, mediaUrl: (a) => `/media/${a}` };

/** Variáveis do "jogo" do teste e o `interpolate` que o runtime passa (o modelo CRU quando falha). */
let vars: Record<string, unknown> = {};
const ctxOf = () => ({ get: (n: string) => vars[n] as never });
const interp = (t: string): string => {
  try {
    return interpolate(t, ctxOf());
  } catch {
    return t;
  }
};

let host: HTMLElement;
const views: SlideView[] = [];
beforeEach(() => {
  vars = {};
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  for (const v of views.splice(0)) v.dispose();
  host.remove();
});

function mount(slide: Slide, extra: Partial<RenderContext> = {}): SlideView {
  const v = renderSlide(host, slide, {
    project: PROJECT,
    assets,
    mode: 'player',
    interpolate: interp,
    evaluate: (e) => Boolean(compileExpr(e).evaluate(ctxOf())),
    ...extra,
  });
  views.push(v);
  return v;
}

const meter = (id: string, c: Partial<MeterControl>): ControlObject => ({
  id,
  name: id,
  kind: 'control',
  x: 10,
  y: 10,
  w: 200,
  h: 20,
  control: {
    type: 'meter',
    value: 'Vida',
    max: '10',
    fill: { type: 'solid', color: '#FF0000' },
    track: { type: 'solid', color: '#40404080' },
    ...c,
  },
});

const fillOf = (v: SlideView, id: string): HTMLElement => v.get(id)?.el.querySelector('.nv-meter-fill') as HTMLElement;

describe('L02 (e) — `control meter`', () => {
  it('fração normativa: clamp((v − min)/(max − min)); 4 sentidos pelo `inset()`', () => {
    vars = { Vida: 4 };
    const slide = {
      ...emptySlide('t.s1'),
      objects: [
        meter('t.s1/1', {}),
        meter('t.s1/2', { direction: 'left' }),
        meter('t.s1/3', { direction: 'up' }),
        meter('t.s1/4', { direction: 'down' }),
        meter('t.s1/5', { min: '2' }),
      ],
    };
    const v = mount(slide);
    expect(fillOf(v, 't.s1/1').style.clipPath).toBe('inset(0 60% 0 0)');
    expect(fillOf(v, 't.s1/2').style.clipPath).toBe('inset(0 0 0 60%)');
    expect(fillOf(v, 't.s1/3').style.clipPath).toBe('inset(60% 0 0 0)');
    expect(fillOf(v, 't.s1/4').style.clipPath).toBe('inset(0 0 60% 0)');
    expect(fillOf(v, 't.s1/5').dataset['nvFraction']).toBe('0.25');
    // reavaliada no refresh (o jogo chama quando a variável muda)
    vars = { Vida: 12 };
    v.refresh();
    expect(fillOf(v, 't.s1/1').style.clipPath).toBe('inset(0 0% 0 0)');
    vars = { Vida: -3 };
    v.refresh();
    expect(fillOf(v, 't.s1/1').style.clipPath).toBe('inset(0 100% 0 0)');
  });

  it('segmentos arredondam para BAIXO; `max ≤ min` = 0; valor que não é número = 0', () => {
    expect(meterFraction({ interpolate: interp }, { ...(meter('x', { segments: 3 }).control as MeterControl) })).toBe(
      0,
    );
    vars = { Vida: 6.6 };
    const seg = meter('x', { segments: 3 }).control as MeterControl;
    expect(meterFraction({ interpolate: interp }, seg)).toBeCloseTo(1 / 3, 9); // 0,66 × 3 = 1,98 → 1 segmento
    vars = { Vida: 2 };
    expect(meterFraction({ interpolate: interp }, { ...seg, max: '3' })).toBeCloseTo(2 / 3, 9);
    vars = { Vida: 5 };
    expect(meterFraction({ interpolate: interp }, { ...seg, max: '0', min: '0' })).toBe(0);
    expect(meterFraction({ interpolate: interp }, { ...seg, max: '2', min: '4' })).toBe(0);
    vars = { Vida: 'muito' };
    expect(meterFraction({ interpolate: interp }, seg)).toBe(0);
    // sem avaliador (palco do editor sem jogo): cheia
    expect(meterFraction({}, seg)).toBe(1);
  });

  it('trilho, preenchimento, cantos e rótulo por cima (com o `style`)', () => {
    vars = { Vida: 3 };
    const v = mount({
      ...emptySlide('t.s1'),
      objects: [
        meter('t.s1/1', {
          radius: 6,
          label: '{Vida}/10',
          style: { font: 'Arimo', size: 14, color: '#FFFFFF', italic: true },
        }),
      ],
    });
    const el = v.get('t.s1/1')?.el as HTMLElement;
    const wrap = el.querySelector('.nv-meter') as HTMLElement;
    expect(wrap.style.borderRadius).toBe('6px');
    expect(wrap.querySelectorAll('svg rect')).toHaveLength(2); // trilho + preenchimento
    const label = el.querySelector('.nv-meter-label') as HTMLElement;
    expect(label.textContent).toBe('3/10');
    expect(label.style.fontStyle).toBe('italic');
    vars = { Vida: 7 };
    v.refresh();
    expect(label.textContent).toBe('7/10');
  });

  it('`meterClip` e `exprNumber` (o modelo `{expr}`; chave na expressão = inválida)', () => {
    expect(meterClip(0.5, undefined)).toBe('inset(0 50% 0 0)');
    expect(meterClip(2, 'up')).toBe('inset(0% 0 0 0)');
    vars = { X: 3 };
    expect(exprNumber({ interpolate: interp }, 'X * 2 + 0.5')).toBe(6.5);
    expect(exprNumber({ interpolate: interp }, 'Y + 1')).toBeNull();
    expect(exprNumber({ interpolate: interp }, 'len("{")')).toBeNull();
    expect(exprNumber({}, 'X')).toBeNull();
  });
});

describe('L02 (e) — `imageExpr` ("Trocar imagem conforme…")', () => {
  const img = (id: string, extra: Partial<ImageObject> = {}): ImageObject => ({
    id,
    name: id,
    kind: 'image',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    image: { asset: A, crop: { l: 0.1, t: 0, r: 0, b: 0 } },
    imageExpr: 'Img',
    ...extra,
  });
  const src = (v: SlideView, id: string): string =>
    (v.get(id)?.el.querySelector('img') as HTMLImageElement | null)?.getAttribute('src') ?? '';

  it('válida troca a imagem; inválida/inexistente/`null` = a base (com o recorte da base)', () => {
    vars = { Img: B };
    const v = mount({ ...emptySlide('t.s1'), objects: [img('t.s1/1')] });
    expect(src(v, 't.s1/1')).toBe(`/img/${B}.png`);
    vars = { Img: 'abc' };
    v.refresh();
    expect(src(v, 't.s1/1')).toBe(`/img/${A}.png`);
    const imgEl = v.get('t.s1/1')?.el.querySelector('img') as HTMLImageElement;
    expect(imgEl.style.left).not.toBe('0%'); // o recorte da base voltou
    vars = { Img: '0000000000000000' }; // 16 hex, mas o projeto não tem
    v.refresh();
    expect(src(v, 't.s1/1')).toBe(`/img/${A}.png`);
    vars = { Img: null };
    v.refresh();
    expect(src(v, 't.s1/1')).toBe(`/img/${A}.png`);
    expect(exprAsset({ interpolate: interp, project: PROJECT }, 'Nada + 1')).toBeUndefined();
  });

  it('precedência: `imageExpr` válida > imagem do MUNDO (`setImage`) > base', () => {
    vars = { Img: null };
    const v = mount({ ...emptySlide('t.s1'), objects: [img('t.s1/1')] });
    v.get('t.s1/1')?.setImage(B);
    expect(src(v, 't.s1/1')).toBe(`/img/${B}.png`);
    vars = { Img: A };
    v.refresh();
    expect(src(v, 't.s1/1')).toBe(`/img/${A}.png`);
    vars = { Img: '' };
    v.refresh();
    expect(src(v, 't.s1/1')).toBe(`/img/${B}.png`);
  });
});

describe('L02 — Campo de Texto com itálico e sublinhado do `style` (pendência do E14)', () => {
  it('o `<input>` recebe `font-style` e `text-decoration`', () => {
    const v = mount({
      ...emptySlide('t.s1'),
      objects: [
        {
          id: 't.s1/1',
          name: 'campo',
          kind: 'control',
          x: 0,
          y: 0,
          w: 200,
          h: 40,
          control: {
            type: 'textInput',
            variable: 'Nome',
            style: { font: 'Arimo', size: 18, color: '#112233', italic: true, underline: 'sng' },
          },
        },
      ],
    });
    const input = v.get('t.s1/1')?.el.querySelector('input') as HTMLInputElement;
    expect(input.style.fontStyle).toBe('italic');
    expect(input.style.textDecorationLine).toBe('underline');
  });
});
