/**
 * Filtro do Slide ao vivo no render (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2.3; `src/filter.ts`):
 * contêiner `nv-filter` com o fundo e os objetos do escopo (ordem z mantida), `ui` e `layout:*` FORA e POR CIMA,
 * camadas de tom/vinheta/linhas/granulação irmãs e sem toque, as 8 funções do `filter:` sempre na mesma ordem,
 * sobreposição sem filtro, `still`/`reduced` sem animação e `dispose` limpando tudo. Sintético.
 */
import { emptySlide, type Project, type SceneObject, type ShapeObject, type Slide } from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import { renderSlide, type AssetResolver, type RenderContext, type SlideView } from '../src/index.ts';
import { FILTER_LIMITS, inFilterScope, scanlineGradient, scanlineProfile, slideFilterCss } from '../src/filter.ts';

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

const rect = (id: string, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x: 10,
  y: 10,
  w: 100,
  h: 50,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#336699' },
  ...extra,
});

function slideWith(
  objects: SceneObject[],
  filter: Slide['filter'],
  bg: Slide['background'] = { type: 'solid', color: '#FFEEDD' },
): Slide {
  return { ...emptySlide('s1'), background: bg, objects, ...(filter ? { filter } : {}) };
}

const ids = (parent: Element): string[] =>
  [...parent.children].map((c) => (c as HTMLElement).dataset['nvId'] ?? (c as HTMLElement).className.toString());

describe('Filtro do Slide no render', () => {
  it('sem filtro (e com intensidade 0) a montagem é a de sempre', () => {
    const a = mount(slideWith([rect('a')], undefined));
    expect(a.root.querySelector('.nv-filter')).toBeNull();
    const b = mount(slideWith([rect('b')], { preset: 'night', intensity: 0 }));
    expect(b.root.querySelector('.nv-filter')).toBeNull();
    expect(b.get('b')?.el.parentElement).toBe(b.root);
  });

  it('contêiner com o fundo e os objetos do palco; ui e layout:* fora e por cima, na ordem relativa', () => {
    const objs = [
      rect('bg-person'),
      rect('layout:adv/box', { ui: false }),
      rect('btn', { ui: true }),
      rect('front-prop'),
      rect('layout:adv/name'),
    ];
    const v = mount(slideWith(objs, { preset: 'memory' }));
    const box = v.root.querySelector<HTMLElement>(':scope > .nv-filter');
    expect(box).not.toBeNull();
    const inside = [...(box as HTMLElement).children].map((c) => c as HTMLElement);
    expect(inside.map((e) => e)).toEqual([v.get('bg-person')?.el, v.get('front-prop')?.el]);
    // depois do contêiner: as camadas, depois os de fora na ordem relativa
    const kids = [...v.root.children] as HTMLElement[];
    const at = kids.indexOf(box as HTMLElement);
    const layers = kids.slice(at + 1).filter((k) => k.dataset['nvFilterLayer']);
    expect(layers.map((l) => l.dataset['nvFilterLayer'])).toEqual(['vignette']);
    const outside = kids.slice(at + 1 + layers.length);
    expect(outside).toEqual([v.get('layout:adv/box')?.el, v.get('btn')?.el, v.get('layout:adv/name')?.el]);
    // fundo sólido também filtrado
    expect((box as HTMLElement).style.backgroundColor.toLowerCase()).toMatch(/ffeedd|255, 238, 221/);
    expect(v.root.style.isolation).toBe('isolate');
  });

  it("scope 'all' leva tudo para dentro (ordem z intacta)", () => {
    const v = mount(
      slideWith([rect('a'), rect('b', { ui: true }), rect('layout:x/c')], { preset: 'noir', scope: 'all' }),
    );
    const box = v.root.querySelector(':scope > .nv-filter') as HTMLElement;
    expect(ids(box)).toEqual(['a', 'b', 'layout:x/c']);
  });

  it('fundo de imagem vai para dentro do contêiner', () => {
    const v = mount(
      slideWith([], { preset: 'cold' }, {
        type: 'image',
        image: { asset: 'aaaaaaaaaaaaaaaa' },
        mode: 'stretch',
      } as Slide['background']),
    );
    const box = v.root.querySelector(':scope > .nv-filter') as HTMLElement;
    expect(box.querySelector(':scope > .nv-bg')).not.toBeNull();
    expect(v.root.querySelector(':scope > .nv-bg')).toBeNull();
  });

  it('as 8 funções do filter sempre na mesma ordem (o Morph interpola)', () => {
    const names = (css: string) => [...css.matchAll(/([a-z-]+)\(/g)].map((m) => m[1]);
    const order = ['brightness', 'contrast', 'saturate', 'sepia', 'grayscale', 'hue-rotate', 'invert', 'blur'];
    expect(names(slideFilterCss(null))).toEqual(order);
    const v = mount(slideWith([rect('a')], { preset: 'dream' }));
    const css = (v.root.querySelector('.nv-filter') as HTMLElement).style.filter;
    expect(names(css)).toEqual(order);
    expect(css).toContain('blur(0.8px)');
    expect(slideFilterCss(null)).toBe(
      'brightness(1) contrast(1) saturate(1) sepia(0) grayscale(0) hue-rotate(0deg) invert(0) blur(0px)',
    );
  });

  it('camadas: tom com mistura, vinheta, linhas e granulação, todas sem toque', () => {
    const v = mount(
      slideWith([rect('a')], {
        tint: { color: '#102030', amount: 0.4, blend: 'screen' },
        vignette: { amount: 0.5 },
        scanlines: { amount: 0.3, spacing: 4 },
        grain: { amount: 0.2, animated: true },
      }),
    );
    const layers = [...v.root.querySelectorAll<HTMLElement>('[data-nv-filter-layer]')];
    expect(layers.map((l) => l.dataset['nvFilterLayer'])).toEqual(['tint', 'vignette', 'scan', 'grain']);
    const [tint, vig, scan, grain] = layers as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    expect(tint.style.mixBlendMode).toBe('screen');
    expect(tint.style.opacity).toBe('0.4');
    expect(vig.style.backgroundImage).toContain('radial-gradient');
    // linhas em ladrilho de IMAGEM de um período (não gradiente: o gradiente fazia moiré no palco reduzido)
    expect(scan.style.backgroundImage).toContain('data:image/png;base64,');
    expect(scan.style.backgroundImage).not.toContain('gradient');
    expect(scan.style.backgroundSize).toBe('4px 4px');
    // (a textura em data: URL o happy-dom não guarda; conferida no Edge — e2e do filtro)
    expect(grain.style.backgroundSize).toMatch(/px/);
    expect(grain.classList.contains('nv-fl-grain-anim')).toBe(true);
    // a folha do filtro: sem toque e respeitando prefers-reduced-motion
    const css = document.querySelector('style[data-nv-render-filter]')?.textContent ?? '';
    expect(css).toContain('.nv-fl{');
    expect(css).toMatch(/\.nv-fl\{[^}]*pointer-events:none/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\{\.nv-fl-grain-anim\{animation:none/);
    expect(css).toContain(`steps(1,end)`);
  });

  it('linhas de varredura: perfil suave (sem degrau duro) com média de meia linha; o PNG é válido', () => {
    const prof = scanlineProfile();
    expect(prof.length).toBeGreaterThanOrEqual(8);
    const mean = prof.reduce((s, v) => s + v, 0) / prof.length;
    expect(Math.abs(mean - 127.5)).toBeLessThan(6);
    // ponta a ponta do período o alfa sobe e desce em rampa (o ladrilho repete sem emenda)
    for (let i = 0; i < prof.length; i++) {
      const next = prof[(i + 1) % prof.length] as number;
      expect(Math.abs(next - (prof[i] as number)), `linha ${i}`).toBeLessThanOrEqual(60);
    }
    const url = scanlineGradient();
    const b64 = /base64,([^")]+)/.exec(url)?.[1] ?? '';
    const bytes = [...atob(b64)].map((c) => c.charCodeAt(0));
    expect(bytes.slice(0, 8)).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    // os alfas do perfil estão no IDAT guardado (sem compressão), na ordem
    const raw: number[] = [];
    for (const a of prof) raw.push(0, 0, 0, 0, a);
    const at = bytes.findIndex((_, i) => raw.every((v, k) => bytes[i + k] === v));
    expect(at).toBeGreaterThan(0);
  });

  it("movimento reduzido e 'still' = granulação estática; reduzido limita o desfoque", () => {
    const f: Slide['filter'] = { grain: { amount: 0.3, animated: true }, blur: 15 };
    const r = mount(slideWith([rect('a')], f), { motion: 'reduced' });
    expect(r.root.querySelector('.nv-fl-grain-anim')).toBeNull();
    expect(r.root.querySelector('.nv-fl-grain')).not.toBeNull();
    expect((r.root.querySelector('.nv-filter') as HTMLElement).style.filter).toContain(
      `blur(${FILTER_LIMITS.reducedBlurPt}px)`,
    );
    const s = mount(slideWith([rect('b')], f), { mode: 'still' });
    expect(s.root.querySelector('.nv-fl-grain-anim')).toBeNull();
    const p = mount(slideWith([rect('c')], f));
    expect(p.root.querySelector('.nv-fl-grain-anim')).not.toBeNull();
    expect((p.root.querySelector('.nv-filter') as HTMLElement).style.filter).toContain('blur(15px)');
  });

  it('sobreposição (pausa/HUD) não leva filtro', () => {
    const v = mount(slideWith([rect('a')], { preset: 'horror' }), { overlay: true });
    expect(v.root.querySelector('.nv-filter, [data-nv-filter-layer]')).toBeNull();
  });

  it('dispose para a animação e remove tudo; o toque continua pela geometria', () => {
    const v = mount(slideWith([rect('a', { on: { click: [{ do: 'next' }] } })], { preset: 'vhs' }));
    expect(v.hitTest(20, 20)?.target.id).toBe('a');
    const grain = v.root.querySelector('.nv-fl-grain') as HTMLElement;
    expect(grain.classList.contains('nv-fl-grain-anim')).toBe(true);
    v.dispose();
    expect(grain.classList.contains('nv-fl-grain-anim')).toBe(false);
    expect(host.querySelector('.nv-filter')).toBeNull();
    expect(host.children.length).toBe(0);
  });

  it('inFilterScope: regra do escopo', () => {
    expect(inFilterScope({ id: 'a' }, 'stage')).toBe(true);
    expect(inFilterScope({ id: 'a', ui: true }, 'stage')).toBe(false);
    expect(inFilterScope({ id: 'layout:l/x' }, 'stage')).toBe(false);
    expect(inFilterScope({ id: 'layout:l/x', ui: true }, 'all')).toBe(true);
  });
});

describe('barril do render (fechamento dos Efeitos Artísticos)', () => {
  it('exporta o critério do escopo e a classe do contêiner — o Morph do runtime usa os MESMOS', async () => {
    const barrel = await import('../src/index.ts');
    const own = await import('../src/filter.ts');
    expect(barrel.inFilterScope).toBe(own.inFilterScope);
    expect(barrel.FILTER_CLASS).toBe('nv-filter');
  });
});
