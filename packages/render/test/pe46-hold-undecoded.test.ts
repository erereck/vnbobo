/**
 * Depois da F8 (PE46, trilha REVEAL) no render: `SlideView.holdUndecoded({ fadeMs })` — o teto do `ready()` venceu e o
 * slide entra assim mesmo: cada imagem AINDA NÃO DECODIFICADA (`<img>` incompleto; `<image>` SVG do fundo/padrões cuja
 * URL o `ready()` ainda não decodificou) fica com opacidade 0 e aparece só depois do `decode()` dela, num esmaecer de
 * `fadeMs` até a opacidade de antes (a transparência da imagem continua). Idempotente; o `dispose` cancela o esmaecer.
 * O `decode()` é controlado pelo teste (happy-dom não baixa imagens); a medida quadro a quadro no Edge está no
 * `player/test/e2e-pe46-reveal.test.ts`. Tudo SINTÉTICO.
 */
import { emptySlide, type ImageObject, type Project, type Slide } from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import { renderSlide, type AssetResolver, type SlideView } from '../src/index.ts';

const PROJECT = project as unknown as Project;
const assets: AssetResolver = { imageUrl: (r) => `/img/${r.asset}.png`, mediaUrl: (a) => `/media/${a}` };
const FADE = 60;

let host: HTMLElement;
const views: SlideView[] = [];
/** `decode()` pendentes por URL (o teste resolve). */
let pending: Map<string, () => void>;
const protos: { decode?: unknown }[] = [];
const saved = new Map<object, unknown>();

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  pending = new Map();
  const fake = function (this: Element): Promise<void> {
    const url = this.getAttribute('src') ?? this.getAttribute('href') ?? '';
    return new Promise<void>((done) => {
      const prev = pending.get(url);
      pending.set(url, () => {
        prev?.();
        done();
      });
    });
  };
  protos.length = 0;
  for (const P of [
    window.HTMLImageElement?.prototype,
    (window as unknown as { SVGImageElement?: { prototype: object } }).SVGImageElement?.prototype,
  ])
    if (P) {
      protos.push(P as { decode?: unknown });
      saved.set(P, (P as { decode?: unknown }).decode);
      (P as { decode?: unknown }).decode = fake;
    }
});
afterEach(() => {
  for (const v of views.splice(0)) v.dispose();
  host.remove();
  for (const P of protos) P.decode = saved.get(P);
});

const decode = (url: string): void => {
  pending.get(url)?.();
  pending.delete(url);
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const image = (id: string, asset: string, alpha?: number): ImageObject =>
  ({
    id,
    name: id,
    kind: 'image',
    x: 10,
    y: 10,
    w: 200,
    h: 100,
    image: alpha === undefined ? { asset } : { asset, alpha },
  }) as unknown as ImageObject;

const slide = (): Slide => ({
  ...emptySlide('demo.p46'),
  background: { type: 'image', image: { asset: 'fundo00000000000' }, mode: 'stretch' },
  objects: [image('demo.p46/1', 'quadro0000000000'), image('demo.p46/2', 'translucido00000', 0.5)],
});

function mount(s: Slide): SlideView {
  const v = renderSlide(host, s, { project: PROJECT, assets, mode: 'player' });
  views.push(v);
  return v;
}

const imgs = (v: SlideView): HTMLImageElement[] => [...v.root.querySelectorAll('img')];
const svgImages = (v: SlideView): Element[] => [...v.root.querySelectorAll('image')];

describe('PE46 — holdUndecoded', () => {
  it('segura <img> e <image> SVG não decodificados; revela cada um depois do decode() com esmaecer', async () => {
    const v = mount(slide());
    void v.ready();
    expect(imgs(v)).toHaveLength(2);
    expect(svgImages(v).length).toBeGreaterThan(0);
    const held = v.holdUndecoded?.({ fadeMs: FADE });
    expect(held).toBe(2 + svgImages(v).length);
    for (const el of [...imgs(v), ...svgImages(v)]) expect((el as HTMLElement).style.opacity).toBe('0');
    // idempotente
    expect(v.holdUndecoded?.({ fadeMs: FADE })).toBe(0);
    // o fundo decodifica: só ele esmaece; o quadro continua invisível
    decode('/img/fundo00000000000.png');
    await wait(FADE / 3);
    const mid = parseFloat((svgImages(v)[0] as SVGElement).style.opacity || '1');
    expect(mid).toBeGreaterThanOrEqual(0);
    expect(mid).toBeLessThan(1);
    expect((imgs(v)[0] as HTMLElement).style.opacity).toBe('0');
    await wait(FADE * 2);
    for (const el of svgImages(v)) expect((el as SVGElement).style.opacity).toBe('');
    expect((imgs(v)[0] as HTMLElement).style.opacity).toBe('0');
    // as imagens do slide decodificam: voltam à opacidade de ANTES (a translúcida continua em 0,5)
    decode('/img/quadro0000000000.png');
    decode('/img/translucido00000.png');
    await wait(FADE * 3);
    expect((imgs(v)[0] as HTMLElement).style.opacity).toBe('');
    expect((imgs(v)[1] as HTMLElement).style.opacity).toBe('0.5');
  });

  it('a imagem translúcida esmaece só até a opacidade dela; fadeMs 0 = aparece no decode', async () => {
    const v = mount({ ...emptySlide('demo.p46b'), objects: [image('demo.p46b/1', 'translucido00000', 0.5)] });
    v.holdUndecoded?.({ fadeMs: FADE * 4 });
    const img = imgs(v)[0] as HTMLImageElement;
    decode('/img/translucido00000.png');
    await wait(FADE * 2);
    const mid = parseFloat(img.style.opacity);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThanOrEqual(0.5);
    const w = mount({ ...emptySlide('demo.p46c'), objects: [image('demo.p46c/1', 'quadro0000000000')] });
    w.holdUndecoded?.({ fadeMs: 0 });
    expect((imgs(w)[0] as HTMLElement).style.opacity).toBe('0');
    decode('/img/quadro0000000000.png');
    await wait(5);
    expect((imgs(w)[0] as HTMLElement).style.opacity).toBe('');
  });

  it('URL SVG já decodificada pelo ready() não é segurada; slide sem imagens = 0; depois do dispose = 0', async () => {
    const v = mount({ ...emptySlide('demo.p46d'), background: slide().background });
    // o `ready()` decodifica a URL do fundo num `Image` à parte (`preloadUrl`)
    const ready = v.ready();
    decode('/img/fundo00000000000.png');
    await ready;
    expect(v.holdUndecoded?.({ fadeMs: FADE })).toBe(0);
    for (const el of svgImages(v)) expect((el as SVGElement).style.opacity).toBe('');
    expect(mount(emptySlide('demo.p46e')).holdUndecoded?.({ fadeMs: FADE })).toBe(0);
    const gone = mount(slide());
    gone.dispose();
    expect(gone.holdUndecoded?.({ fadeMs: FADE })).toBe(0);
  });

  it('dispose no meio do esmaecer: nada mais muda (o rAF é cancelado)', async () => {
    const v = mount({ ...emptySlide('demo.p46f'), objects: [image('demo.p46f/1', 'quadro0000000000')] });
    v.holdUndecoded?.({ fadeMs: FADE * 4 });
    const img = imgs(v)[0] as HTMLImageElement;
    decode('/img/quadro0000000000.png');
    await wait(FADE);
    v.dispose();
    const at = img.style.opacity;
    await wait(FADE * 4);
    expect(img.style.opacity).toBe(at);
  });
});
