/**
 * W19 (3ª rodada da caça a bugs), PPTX-11: áudio com "Ocultar durante a apresentação" (`showWhenStopped="0"` do
 * PowerPoint → `hideWhenStopped`; é o que o "Reproduzir em segundo plano" marca) aparecia no jogo ENQUANTO tocava — e um
 * toque no ícone pausava a música. No PowerPoint o ícone desse áudio nunca aparece na apresentação. Regra: no jogo
 * (`mode: 'player'`) o ÁUDIO com a opção fica escondido e fora do toque o tempo todo; o VÍDEO segue o nome da opção
 * (some só parado). No editor e nas miniaturas o ícone continua visível (W17, erick-06). Sintético.
 */
import { emptySlide, type MediaObject, type Project, type SceneObject, type Slide } from '@vnbobo/format';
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

const click = { click: [{ do: 'next' as const }] };

/** O "tema" do slide 1: áudio em segundo plano, ícone no canto, com o toque do PowerPoint (`ppaction://media`). */
const AUDIO: MediaObject = {
  id: 't.s1/4',
  name: 'tema',
  kind: 'media',
  x: 900,
  y: 10,
  w: 40,
  h: 40,
  media: { asset: 'ffffffffffffffff', type: 'audio', hideWhenStopped: true, loop: true, playAcrossSlides: 999 },
  poster: { asset: '1111111111111111' },
  on: { click: [{ do: 'media', target: 't.s1/4', op: 'toggle' }] },
};

const VIDEO: MediaObject = {
  ...AUDIO,
  id: 't.s1/5',
  name: 'vídeo',
  x: 0,
  y: 300,
  w: 200,
  h: 120,
  media: { asset: 'eeeeeeeeeeeeeeee', type: 'video', hideWhenStopped: true },
  on: { click: [{ do: 'media', target: 't.s1/5', op: 'toggle' }] },
};

function mount(mode: RenderContext['mode'], ...objects: SceneObject[]): SlideView {
  const slide: Slide = { ...emptySlide('t.s1'), objects };
  const v = renderSlide(host, slide, { project: PROJECT, assets, mode });
  views.push(v);
  return v;
}

const paintOf = (v: SlideView, id: string): HTMLElement => v.get(id)?.el.querySelector('.nv-paint') as HTMLElement;

/** O navegador começou a tocar a mídia (o happy-dom não toca: o teste marca e dispara o evento). */
function playing(v: SlideView, id: string): HTMLMediaElement {
  const m = v.get(id)?.media() as HTMLMediaElement;
  Object.defineProperty(m, 'paused', { value: false, configurable: true });
  m.dispatchEvent(new Event('play'));
  m.dispatchEvent(new Event('playing'));
  return m;
}

describe('PPTX-11 — áudio "Ocultar durante a apresentação" nunca aparece no jogo', () => {
  it('tocando, o ícone do áudio continua escondido e o toque passa por ele (vai ao que está embaixo)', () => {
    const under = {
      id: 't.s1/1',
      name: 'Fundo clicável',
      kind: 'shape',
      x: 880,
      y: 0,
      w: 80,
      h: 80,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#336699' },
      on: click,
    } as SceneObject;
    const v = mount('player', under, AUDIO);
    expect(paintOf(v, AUDIO.id).style.visibility).toBe('hidden');
    expect(v.hitTest(920, 30)?.target.id).toBe('t.s1/1');
    playing(v, AUDIO.id);
    // antes: o ícone aparecia (visibility '') e o toque ia para ele (pausava a música)
    expect(paintOf(v, AUDIO.id).style.visibility).toBe('hidden');
    expect(v.hitTest(920, 30)?.target.id).toBe('t.s1/1');
  });

  it('sozinho no canto: tocando, o toque no ícone não acerta nada', () => {
    const v = mount('player', AUDIO);
    playing(v, AUDIO.id);
    expect(v.hitTest(920, 30)).toBeNull();
  });

  it('o vídeo com a opção segue o nome dela: escondido parado, aparece e recebe o toque tocando', () => {
    const v = mount('player', VIDEO);
    expect(paintOf(v, VIDEO.id).style.visibility).toBe('hidden');
    expect(v.hitTest(100, 360)).toBeNull();
    playing(v, VIDEO.id);
    expect(paintOf(v, VIDEO.id).style.visibility).toBe('');
    expect(v.hitTest(100, 360)?.target.id).toBe(VIDEO.id);
  });

  it('no editor e nas miniaturas o ícone do áudio continua visível (W17, erick-06)', () => {
    expect(paintOf(mount('editor', AUDIO), AUDIO.id).style.visibility).toBe('');
    expect(paintOf(mount('still', AUDIO), AUDIO.id).style.visibility).toBe('');
  });

  it('áudio SEM a opção continua visível no jogo (o autor quer o ícone)', () => {
    const shown: MediaObject = { ...AUDIO, media: { asset: 'ffffffffffffffff', type: 'audio' } };
    const v = mount('player', shown);
    expect(paintOf(v, AUDIO.id).style.visibility).toBe('');
    expect(v.hitTest(920, 30)?.target.id).toBe(AUDIO.id);
  });
});
