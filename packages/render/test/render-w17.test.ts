/**
 * W17 (caça a bugs pelo uso real), erick-06: áudio com "Ocultar quando não estiver tocando" (`hideWhenStopped`, o
 * padrão do Inserir › Áudio do editor) ficava INVISÍVEL no palco do editor e na miniatura — só as alças apareciam
 * quando selecionado. A regra: esconder vale na apresentação (`mode: 'player'`); no editor (`'editor'`) e nas imagens
 * paradas (`'still'` — miniaturas) o ícone fica visível e tocável, como no modo Normal do PowerPoint. Sintético.
 */
import { emptySlide, type MediaObject, type Project, type Slide } from '@vnbobo/format';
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

const AUDIO: MediaObject = {
  id: 't.s1/1',
  name: 'Áudio 1',
  kind: 'media',
  x: 100,
  y: 100,
  w: 40,
  h: 40,
  media: { asset: 'ffffffffffffffff', type: 'audio', hideWhenStopped: true },
  poster: { asset: '1111111111111111' },
};

function slideWith(...objects: Slide['objects']): Slide {
  return { ...emptySlide('t.s1'), objects };
}

function mount(mode: RenderContext['mode']): SlideView {
  const v = renderSlide(host, slideWith(AUDIO), { project: PROJECT, assets, mode });
  views.push(v);
  return v;
}

const paintOf = (v: SlideView): HTMLElement => v.get(AUDIO.id)?.el.querySelector('.nv-paint') as HTMLElement;

describe('erick-06 — áudio "ocultar quando parado" no editor e nas miniaturas', () => {
  it('no jogo (player) continua escondido enquanto não toca', () => {
    const v = mount('player');
    expect(paintOf(v).style.visibility).toBe('hidden');
  });

  it('no palco do editor o ícone fica visível', () => {
    const v = mount('editor');
    expect(paintOf(v).style.visibility).toBe('');
  });

  it('na miniatura (imagem parada, `still`) o ícone também aparece', () => {
    const v = mount('still');
    expect(paintOf(v).style.visibility).toBe('');
  });
});
