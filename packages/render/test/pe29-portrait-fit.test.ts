/**
 * Depois da F8 (PE29) no render: o encaixe `contain`/`cover` da vaga `portrait` chega PRONTO do resolvedor como
 * `ImageRef.crop` (`portraitFitCrop`, formato) — NEGATIVO no `contain` (a imagem inteira, centrada, com sobra
 * transparente) e POSITIVO no `cover` (corta, pelo foco). O render desenha os dois sem distorcer, no objeto
 * IMAGEM (`<img>` dentro do `.nv-area`, em %) e no PREENCHIMENTO de imagem de uma forma (`<image>` SVG dentro de um
 * `<svg overflow=hidden>` no `<pattern>`). Repro SINTÉTICO: imagem 400×800 numa caixa 80×80. Sem `crop`, o DOM de
 * sempre. (As medidas em px no Edge estão no CONTRACT.md, PE29.)
 */
import {
  emptySlide,
  portraitFitCrop,
  type ImageObject,
  type ImageRef,
  type Insets,
  type Project,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import { renderSlide, type AssetResolver, type SlideView } from '../src/index.ts';

const PROJECT = project as unknown as Project;
const assets: AssetResolver = { imageUrl: (r) => `/img/${r.asset}.png`, mediaUrl: (a) => `/media/${a}` };
const ASSET = 'a0a0a0a0a0a0a0a0';
const BOX = { w: 80, h: 80 };
const IMG = { w: 400, h: 800 };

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

function mount(objects: Slide['objects']): SlideView {
  const v = renderSlide(host, { ...emptySlide('demo.p29'), objects }, { project: PROJECT, assets, mode: 'player' });
  views.push(v);
  return v;
}

const ref = (crop?: Insets): ImageRef => (crop ? { asset: ASSET, crop } : { asset: ASSET });

const imageObj = (id: string, crop?: Insets): ImageObject => ({
  id,
  name: id,
  kind: 'image',
  x: 100,
  y: 50,
  ...BOX,
  image: ref(crop),
});

const shapeObj = (id: string, crop?: Insets): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x: 300,
  y: 50,
  ...BOX,
  geometry: { preset: 'rect' },
  fill: { type: 'image', mode: 'stretch', image: ref(crop) },
});

/** Caixa (px, no referencial da área 80×80) do `<img>` do objeto imagem — os estilos são % da área. */
function imgBox(v: SlideView, id: string): { x: number; y: number; w: number; h: number } {
  const img = v.get(id)?.el.querySelector<HTMLImageElement>('.nv-area img');
  if (!img) throw new Error('sem <img>');
  const pct = (s: string): number => Number.parseFloat(s) / 100;
  return {
    x: pct(img.style.left) * BOX.w,
    y: pct(img.style.top) * BOX.h,
    w: pct(img.style.width) * BOX.w,
    h: pct(img.style.height) * BOX.h,
  };
}

/** Caixa (pt) do `<image>` SVG do preenchimento de imagem da forma (dentro do `<svg>` da área, no `<pattern>`). */
function fillBox(v: SlideView, id: string): { x: number; y: number; w: number; h: number; clip: string | null } {
  const el = v.get(id)?.el;
  const fill = el?.querySelector('path')?.getAttribute('fill') ?? '';
  const pid = /url\(#([^)]+)\)/.exec(fill)?.[1];
  const pat = pid ? el?.ownerDocument.getElementById(pid) : null;
  const image = pat?.querySelector('image');
  if (!image) throw new Error('sem <image> no padrão');
  const n = (a: string): number => Number(image.getAttribute(a));
  return {
    x: n('x'),
    y: n('y'),
    w: n('width'),
    h: n('height'),
    clip: image.parentElement?.getAttribute('overflow') ?? null,
  };
}

const near = (a: number, b: number): void => expect(Math.abs(a - b)).toBeLessThanOrEqual(0.5);

describe('PE29 — encaixe do retrato no objeto imagem', () => {
  it('contain (crop negativo): 400×800 em 80×80 → 40×80 centrada (x 20), sem distorcer', () => {
    const crop = portraitFitCrop('contain', BOX, IMG);
    expect(crop).toEqual({ l: -0.5, t: 0, r: -0.5, b: 0 });
    const b = imgBox(mount([imageObj('demo.p29/1', crop ?? undefined)]), 'demo.p29/1');
    near(b.w, 40);
    near(b.h, 80);
    near(b.x, 20);
    near(b.y, 0);
    near(b.w / b.h, IMG.w / IMG.h);
  });

  it('cover (crop positivo): 80×160 deslocada pelo recorte do foco; sem foco, centrada', () => {
    const centered = imgBox(
      mount([imageObj('demo.p29/2', portraitFitCrop('cover', BOX, IMG) ?? undefined)]),
      'demo.p29/2',
    );
    near(centered.w, 80);
    near(centered.h, 160);
    near(centered.y, -40);
    // foco nos olhos (y 0,6 da imagem): o recorte desce — t = 0,35 → −56 px
    const focused = portraitFitCrop('cover', BOX, IMG, { x: 0.5, y: 0.6 });
    const b = imgBox(mount([imageObj('demo.p29/3', focused ?? undefined)]), 'demo.p29/3');
    near(b.w, 80);
    near(b.h, 160);
    near(b.x, 0);
    near(b.y, -56);
    // foco no alto (y 0,2): preso à borda de cima da imagem
    const top = imgBox(
      mount([imageObj('demo.p29/4', portraitFitCrop('cover', BOX, IMG, { x: 0.5, y: 0.2 }) ?? undefined)]),
      'demo.p29/4',
    );
    near(top.y, 0);
  });

  it('crop ausente: o DOM de sempre (esticada na caixa)', () => {
    const v = mount([imageObj('demo.p29/5')]);
    const img = v.get('demo.p29/5')?.el.querySelector<HTMLImageElement>('.nv-area img');
    expect([img?.style.left, img?.style.top, img?.style.width, img?.style.height]).toEqual([
      '0%',
      '0%',
      '100%',
      '100%',
    ]);
    const plain = v.get('demo.p29/5')?.el.innerHTML;
    const again = mount([imageObj('demo.p29/5')]).get('demo.p29/5')?.el.innerHTML;
    expect(again).toBe(plain);
  });
});

describe('PE29 — encaixe do retrato no preenchimento de imagem de forma', () => {
  it('contain: <image> 40×80 em x 20 dentro da área 80×80 com overflow hidden', () => {
    const b = fillBox(mount([shapeObj('demo.p29/6', portraitFitCrop('contain', BOX, IMG) ?? undefined)]), 'demo.p29/6');
    near(b.w, 40);
    near(b.h, 80);
    near(b.x, 20);
    near(b.y, 0);
    expect(b.clip).toBe('hidden');
  });

  it('cover com foco: <image> 80×160 em y −56 (recortada pela área)', () => {
    const crop = portraitFitCrop('cover', BOX, IMG, { x: 0.5, y: 0.6 });
    const b = fillBox(mount([shapeObj('demo.p29/7', crop ?? undefined)]), 'demo.p29/7');
    near(b.w, 80);
    near(b.h, 160);
    near(b.x, 0);
    near(b.y, -56);
    expect(b.clip).toBe('hidden');
  });

  it('crop ausente: <image> 80×80 na origem (como antes)', () => {
    const b = fillBox(mount([shapeObj('demo.p29/8')]), 'demo.p29/8');
    expect([b.x, b.y, b.w, b.h]).toEqual([0, 0, 80, 80]);
  });
});
