/**
 * Depois da F8 (PE47, trilha LOAD) no render: `SlideView.rebindImages({ fadeMs })` — o slide entrou com o teto vencido e
 * a URL PROVISÓRIA de imagens cujo pacote de mídia ainda baixava; quando o resolvedor passa a dar outra URL, o
 * `rebindImages` pede de novo cada URL que a montagem pediu e troca as que MUDARAM: `<img>`, `<image>` SVG (fundo,
 * preenchimentos) e o `background-image` do texto. Cada `<img>`/`<image>` trocada fica invisível até o `decode()` e
 * esmaece até a opacidade de antes. Idempotente; nada mudou = 0; depois do `dispose` = 0. O `decode()` é controlado
 * pelo teste (happy-dom não baixa imagens). Tudo SINTÉTICO.
 */
import { emptySlide, type ImageObject, type Project, type Slide } from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import { renderSlide, type AssetResolver, type SlideView } from '../src/index.ts';

const PROJECT = project as unknown as Project;
const FADE = 40;

/** Resolvedor com pacotes "a caminho": a provisória por arquivo até o teste marcar o asset como pronto. */
function packedResolver(): AssetResolver & { ready: Set<string>; calls: number } {
  const ready = new Set<string>();
  const r = {
    ready,
    calls: 0,
    imageUrl(ref: { asset: string }) {
      r.calls++;
      return ready.has(ref.asset) ? `blob:teste/${ref.asset}` : `data:image/png;base64,AAAA#${ref.asset}`;
    },
    mediaUrl: (a: string) => `/media/${a}`,
  };
  return r;
}

let host: HTMLElement;
const views: SlideView[] = [];
let pending: Map<string, () => void>;
const protos: { decode?: unknown }[] = [];
const saved = new Map<object, unknown>();

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  pending = new Map();
  // as provisórias (data:) decodificam na hora; as definitivas esperam o teste
  const fake = function (this: Element): Promise<void> {
    const url = this.getAttribute('src') ?? this.getAttribute('href') ?? '';
    if (url.startsWith('data:')) return Promise.resolve();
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
  ...emptySlide('demo.p47'),
  background: { type: 'image', image: { asset: 'fundo00000000000' }, mode: 'stretch' },
  objects: [image('demo.p47/1', 'quadro0000000000'), image('demo.p47/2', 'translucido00000', 0.5)],
});

function mount(s: Slide, assets: AssetResolver): SlideView {
  const v = renderSlide(host, s, { project: PROJECT, assets, mode: 'player' });
  views.push(v);
  return v;
}

const imgs = (v: SlideView): HTMLImageElement[] => [...v.root.querySelectorAll('img')];
const svgImages = (v: SlideView): Element[] => [...v.root.querySelectorAll('image')];

describe('PE47 — rebindImages', () => {
  it('troca só as URLs que mudaram, cada imagem invisível até o decode() e com esmaecer; idempotente', async () => {
    const res = packedResolver();
    const v = mount(slide(), res);
    expect(imgs(v).map((i) => i.getAttribute('src'))).toEqual([
      'data:image/png;base64,AAAA#quadro0000000000',
      'data:image/png;base64,AAAA#translucido00000',
    ]);
    // nada pronto ainda: nada a trocar
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(0);
    // chega o pacote do quadro: só ele troca
    res.ready.add('quadro0000000000');
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(1);
    const [quadro, translucido] = imgs(v) as [HTMLImageElement, HTMLImageElement];
    expect(quadro.getAttribute('src')).toBe('blob:teste/quadro0000000000');
    expect(quadro.style.opacity).toBe('0');
    expect(translucido.getAttribute('src')).toBe('data:image/png;base64,AAAA#translucido00000');
    // idempotente
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(0);
    await wait(0);
    decode('blob:teste/quadro0000000000');
    await wait(FADE * 3);
    expect(quadro.style.opacity).toBe('');
    // o resto chega: a translúcida volta à opacidade DELA; o fundo SVG também troca
    res.ready.add('translucido00000');
    res.ready.add('fundo00000000000');
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(1 + svgImages(v).length);
    expect(translucido.style.opacity).toBe('0');
    for (const el of svgImages(v)) {
      expect(el.getAttribute('href')).toBe('blob:teste/fundo00000000000');
      expect((el as SVGElement).style.opacity).toBe('0');
    }
    await wait(0);
    decode('blob:teste/translucido00000');
    decode('blob:teste/fundo00000000000');
    await wait(FADE * 3);
    expect(translucido.style.opacity).toBe('0.5');
    for (const el of svgImages(v)) expect((el as SVGElement).style.opacity).toBe('');
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(0);
  });

  it('depois do holdUndecoded: a provisória já decodificada não é segurada; o rebind segura e revela a nova', async () => {
    const res = packedResolver();
    const v = mount({ ...emptySlide('demo.p47b'), objects: [image('demo.p47b/1', 'quadro0000000000')] }, res);
    await v.ready();
    const img = imgs(v)[0] as HTMLImageElement;
    // happy-dom: \`complete\`/\`naturalWidth\` do data: não valem — o hold pode segurar; o que importa é o depois
    v.holdUndecoded?.({ fadeMs: FADE });
    res.ready.add('quadro0000000000');
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(1);
    expect(img.style.opacity).toBe('0');
    await wait(0);
    decode('blob:teste/quadro0000000000');
    await wait(FADE * 3);
    expect(img.style.opacity).toBe('');
  });

  it('resolvedor sem provisórias (todo resolvedor de antes): 0 trocas; depois do dispose: 0', () => {
    const plain: AssetResolver = { imageUrl: (r) => `/img/${r.asset}.png`, mediaUrl: (a) => `/media/${a}` };
    const v = mount(slide(), plain);
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(0);
    const res = packedResolver();
    const w = mount(slide(), res);
    res.ready.add('quadro0000000000');
    w.dispose();
    expect(w.rebindImages?.({ fadeMs: FADE })).toBe(0);
  });

  it('a mesma provisória para duas imagens diferentes: não troca nenhuma (não há como saber qual é qual)', () => {
    const ready = new Set<string>();
    const same: AssetResolver = {
      imageUrl: (r) => (ready.has(r.asset) ? `blob:teste/${r.asset}` : 'data:image/png;base64,AAAA'),
      mediaUrl: (a) => `/media/${a}`,
    };
    const v = mount(
      {
        ...emptySlide('demo.p47c'),
        objects: [image('demo.p47c/1', 'aaaa000000000000'), image('demo.p47c/2', 'bbbb000000000000')],
      },
      same,
    );
    ready.add('aaaa000000000000');
    ready.add('bbbb000000000000');
    expect(v.rebindImages?.({ fadeMs: FADE })).toBe(0);
  });
});
