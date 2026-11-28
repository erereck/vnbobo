// @vitest-environment happy-dom
/**
 * Filtro do Slide (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2.3) no MORPH: o objeto pareado que mora no
 * contêiner `nv-filter` sobe para uma cópia do contêiner na camada do Morph (continua filtrado), o `filter:` vai do
 * de saída ao de entrada (as 8 funções na mesma ordem — sem piscar), as camadas (tom, vinheta…) sobem por cima e se
 * cruzam; no fim tudo volta ao lugar. Sintético.
 */
import type { ShapeObject, Slide } from '@vnbobo/format';
import { renderSlide, type SlideView } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import { runTransition } from '../src/index.ts';
import { ASSETS, FIXTURE, simpleSlide } from './dom-support.ts';

const rect = (id: string, x: number): ShapeObject => ({
  id,
  name: 'Herói',
  kind: 'shape',
  x,
  y: 100,
  w: 80,
  h: 80,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#FF0000' },
});

let host: HTMLElement | null = null;
const views: SlideView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.dispose();
  host?.remove();
  host = null;
});

function mount(slide: Slide): SlideView {
  host ??= document.body.appendChild(document.createElement('div'));
  const v = renderSlide(host, slide, { project: FIXTURE, assets: ASSETS, mode: 'player' });
  views.push(v);
  return v;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Espera o meio do Morph: o objeto fora do contêiner original e o valor da função entre os extremos. */
async function midway(el: HTMLElement, box: HTMLElement, fn: RegExp, lo: number, hi: number): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const p = el.parentElement;
    if (p && p !== box) {
      const v = Number(fn.exec(p.style.filter)?.[1]);
      if (v > lo && v < hi) return p.style.filter;
    }
    await sleep(5);
  }
  throw new Error('o Morph não passou pelo meio');
}

describe('Morph com Filtro do Slide', () => {
  it('filtro diferente nos dois lados: objeto filtrado na camada, filter interpolado, camadas cruzadas e restauradas', async () => {
    const a = mount(
      simpleSlide('a', { objects: [rect('a/1', 100)], filter: { brightness: 0.5, vignette: { amount: 0.6 } } }),
    );
    const b = mount(
      simpleSlide('b', {
        objects: [rect('b/1', 500)],
        filter: { brightness: 1.5, tint: { color: '#0000FF', amount: 0.4 } },
      }),
    );
    const el = b.get('b/1')?.el as HTMLElement;
    const box = b.root.querySelector(':scope > .nv-filter') as HTMLElement;
    expect(el.parentElement).toBe(box);
    const run = runTransition(
      a,
      b,
      { type: 'morph', ms: 240, msSource: 'explicit' },
      {
        morph: { pairs: [{ from: 'a/1', to: 'b/1', rule: 'nameAndContent' }], fadeOut: [], fadeIn: [] },
        reduceFlashes: false,
      },
    );
    const mid = await midway(el, box, /brightness\(([\d.]+)\)/, 0.5, 1.5);
    const lifted = el.parentElement as HTMLElement;
    expect(lifted.classList.contains('nv-filter')).toBe(true);
    expect(mid).toMatch(
      /^brightness\(.*\) contrast\(.*\) saturate\(.*\) sepia\(.*\) grayscale\(.*\) hue-rotate\(.*\) invert\(.*\) blur\(.*\)$/,
    );
    // as camadas dos dois lados estão na camada do Morph, por cima do objeto
    const layer = lifted.parentElement as HTMLElement;
    const kinds = [...layer.querySelectorAll<HTMLElement>('[data-nv-filter-layer]')].map(
      (l) => l.dataset['nvFilterLayer'],
    );
    expect(kinds).toEqual(['vignette', 'tint']);
    await run;
    expect(el.parentElement).toBe(box);
    expect(b.root.querySelector(':scope > [data-nv-filter-layer="tint"]')).not.toBeNull();
    expect((b.root.querySelector('[data-nv-filter-layer="tint"]') as HTMLElement).style.opacity).toBe('0.4');
    expect(a.root.querySelector(':scope > [data-nv-filter-layer="vignette"]')).not.toBeNull();
    expect(document.querySelectorAll('.nv-filter').length).toBe(2);
  });

  it('mesmo filtro: camadas de entrada cheias, as de saída escondidas e devolvidas', async () => {
    const f: Slide['filter'] = { preset: 'memory' };
    const a = mount(simpleSlide('a', { objects: [rect('a/1', 100)], filter: f }));
    const b = mount(simpleSlide('b', { objects: [rect('b/1', 500)], filter: f }));
    const vigA = a.root.querySelector('[data-nv-filter-layer="vignette"]') as HTMLElement;
    const vigB = b.root.querySelector('[data-nv-filter-layer="vignette"]') as HTMLElement;
    const run = runTransition(
      a,
      b,
      { type: 'morph', ms: 240, msSource: 'explicit' },
      {
        morph: { pairs: [{ from: 'a/1', to: 'b/1', rule: 'nameAndContent' }], fadeOut: [], fadeIn: [] },
        reduceFlashes: false,
      },
    );
    await sleep(110);
    expect(vigA.style.visibility).toBe('hidden');
    expect(vigB.parentElement).not.toBe(b.root);
    expect(vigB.style.opacity).toBe('0.45');
    await run;
    expect(vigA.style.visibility).toBe('');
    expect(vigB.parentElement).toBe(b.root);
  });

  it('entrar num slide com filtro vindo de um sem filtro: parte do neutro', async () => {
    const a = mount(simpleSlide('a', { objects: [rect('a/1', 100)] }));
    const b = mount(simpleSlide('b', { objects: [rect('b/1', 500)], filter: { grayscale: 1 } }));
    const el = b.get('b/1')?.el as HTMLElement;
    const run = runTransition(
      a,
      b,
      { type: 'morph', ms: 240, msSource: 'explicit' },
      {
        morph: { pairs: [{ from: 'a/1', to: 'b/1', rule: 'nameAndContent' }], fadeOut: [], fadeIn: [] },
        reduceFlashes: false,
      },
    );
    const box = b.root.querySelector(':scope > .nv-filter') as HTMLElement;
    expect(await midway(el, box, /grayscale\(([\d.]+)\)/, 0, 1)).toContain('grayscale(');
    await run;
    expect(el.parentElement?.classList.contains('nv-filter')).toBe(true);
  });

  it('sair de um slide com filtro para um sem filtro: o objeto do par vai para a cópia, do filtro ao neutro', async () => {
    const a = mount(simpleSlide('a', { objects: [rect('a/1', 100)], filter: { grayscale: 1, brightness: 0.5 } }));
    const b = mount(simpleSlide('b', { objects: [rect('b/1', 500), rect('layout:l/fala', 0)] }));
    expect(b.root.querySelector('.nv-filter')).toBeNull();
    expect(a.root.querySelector(':scope > .nv-filter')).not.toBeNull();
    const el = b.get('b/1')?.el as HTMLElement;
    const speech = b.get('layout:l/fala')?.el as HTMLElement;
    expect(el.parentElement).toBe(b.root);
    const run = runTransition(
      a,
      b,
      { type: 'morph', ms: 240, msSource: 'explicit' },
      {
        morph: {
          pairs: [
            { from: 'a/1', to: 'b/1', rule: 'nameAndContent' },
            { from: 'a/1', to: 'layout:l/fala', rule: 'nameAndContent' },
          ],
          fadeOut: [],
          fadeIn: [],
        },
        reduceFlashes: false,
      },
    );
    // 1º quadro: já dentro da cópia do contêiner, com o filtro de SAÍDA (sem salto para o cru)
    await sleep(0);
    const lifted = el.parentElement as HTMLElement;
    expect(lifted.classList.contains('nv-filter')).toBe(true);
    expect(lifted.style.filter).toMatch(/^brightness\(0\.[5-9]\d*\) .*grayscale\((0\.\d+|1)\)/);
    // a fala (layout:*) está fora do escopo `stage`: sobe crua, fora da cópia
    expect(speech.parentElement?.classList.contains('nv-filter')).toBe(false);
    expect(await midway(el, b.root, /grayscale\(([\d.]+)\)/, 0, 1)).toMatch(
      /^brightness\(.*\) contrast\(.*\) saturate\(.*\) sepia\(.*\) grayscale\(.*\) hue-rotate\(.*\) invert\(.*\) blur\(.*\)$/,
    );
    await run;
    expect(el.parentElement).toBe(b.root);
    expect(speech.parentElement).toBe(b.root);
    expect(document.querySelectorAll('.nv-filter').length).toBe(1);
  });
});
