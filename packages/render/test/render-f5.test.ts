/**
 * F5 (P01) no render: nada da F5 entra aqui (o render só recebe o slide RESOLVIDO), mas (1) a montagem
 * com o mundo segue a LINHAGEM (`effectiveOverrideOf`: a cópia desvinculada vê o mundo gravado no ID
 * do original; o do próprio ID vence) e (2) a escala do texto de FALA do jogador
 * (`RenderContext.textScale`) vale só nas formas `dialogue`/`speaker`, com `SlideView.setTextScale`
 * reconstruindo só elas. O REAJUSTE (encolher até caber) mede no DOM: em happy-dom não há layout e a
 * escala pedida fica (o reajuste é medido no Edge — `runtime/test/e2e-f5.test.ts`).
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

const body = (text: string, size: number, extra: Partial<TextBody> = {}): TextBody => ({
  insets: { l: 0, t: 0, r: 0, b: 0 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text, font: 'Carlito', size, color: '#FFFFFF' }] }],
  ...extra,
});

const box = (id: string, text: TextBody, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x: 10,
  y: 20,
  w: 300,
  h: 80,
  geometry: { preset: 'rect' },
  fill: { type: 'none' },
  text,
  ...extra,
});

const fontSizes = (v: SlideView, id: string): string[] =>
  [...(v.get(id)?.el.querySelectorAll<HTMLElement>('.nv-text span') ?? [])]
    .map((s) => s.style.fontSize)
    .filter((x) => x !== '');

describe('montagem com o mundo pela linhagem (aliases)', () => {
  it('a cópia desvinculada segue o mundo gravado no ID do original (e no do original do original); o do próprio ID vence', () => {
    const slide: Slide = {
      ...emptySlide('demo.s5'),
      objects: [
        box('demo.s5/100', body('base', 20), { aliases: ['demo.s1/2'] }),
        box('demo.s5/101', body('base', 20), { aliases: ['demo.s3/7', 'demo.s1/3'] }),
        box('demo.s5/102', body('base', 20), { aliases: ['demo.s1/4'] }),
      ],
    };
    const world = {
      objects: {
        'demo.s1/2': { visible: false },
        'demo.s1/3': { text: 'raiz', x: 55 },
        'demo.s3/7': { text: 'meio' },
        'demo.s1/4': { visible: false },
        'demo.s5/102': { visible: true },
      },
      identities: {},
    };
    const v = mount(slide, { world });
    expect(v.get('demo.s5/100')?.el.style.visibility).toBe('hidden');
    const b = v.get('demo.s5/101')?.el;
    expect(b?.textContent).toContain('meio'); // o mais PRÓXIMO da linhagem vence a raiz
    expect(b?.style.left).toBe('55px'); // campo a campo: a posição veio da raiz
    expect(v.get('demo.s5/102')?.el.style.visibility).toBe(''); // o mundo no ID da própria cópia vence
    // sem linhagem: a regra de antes (o objeto não vê o mundo de outro ID)
    const plain = mount({ ...emptySlide('demo.s6'), objects: [box('demo.s6/1', body('base', 20))] }, { world });
    expect(plain.get('demo.s6/1')?.el.style.visibility).toBe('');
  });
});

describe('escala do texto de fala do jogador (RenderContext.textScale)', () => {
  const slide = (): Slide => ({
    ...emptySlide('demo.s9'),
    objects: [
      box('demo.s9/1', body('fala longa', 24, { role: 'dialogue' })),
      box('demo.s9/2', body('Nome', 18, { role: 'speaker', autofit: 'normal', fontScale: 0.5 })),
      box('demo.s9/3', body('placa', 16)),
      box('demo.s9/4', body('dado', 16, { role: 'data' })),
      box('demo.s9/5', body('vertical', 16, { role: 'dialogue', vert: 'vert' })),
    ],
  });

  it('sem escala (ou 1) nada muda', () => {
    const a = mount(slide());
    const b = mount(slide(), { textScale: 1 });
    for (const id of ['demo.s9/1', 'demo.s9/2', 'demo.s9/3']) expect(fontSizes(b, id)).toEqual(fontSizes(a, id));
    expect(fontSizes(a, 'demo.s9/1')).toEqual(['24px']);
    expect(fontSizes(a, 'demo.s9/2')).toEqual(['9px']);
  });

  it('vale só nas formas dialogue/speaker (multiplica a escala do corpo); texto vertical e outros papéis ficam', () => {
    const v = mount(slide(), { textScale: 1.5 });
    expect(fontSizes(v, 'demo.s9/1')).toEqual(['36px']);
    expect(fontSizes(v, 'demo.s9/2')).toEqual(['13.5px']);
    expect(fontSizes(v, 'demo.s9/3')).toEqual(['16px']);
    expect(fontSizes(v, 'demo.s9/4')).toEqual(['16px']);
    expect(fontSizes(v, 'demo.s9/5')).toEqual(['16px']);
  });

  it('setTextScale reconstrói SÓ as caixas de fala e devolve os IDs; voltar a 1 devolve o tamanho original', () => {
    const v = mount(slide());
    const before = v.get('demo.s9/3')?.el.querySelector('.nv-text');
    expect(v.setTextScale?.(0.75)).toEqual(['demo.s9/1', 'demo.s9/2']);
    expect(fontSizes(v, 'demo.s9/1')).toEqual(['18px']);
    expect(v.get('demo.s9/3')?.el.querySelector('.nv-text')).toBe(before);
    expect(v.setTextScale?.(0.75)).toEqual([]);
    expect(v.setTextScale?.(1)).toEqual(['demo.s9/1', 'demo.s9/2']);
    expect(fontSizes(v, 'demo.s9/1')).toEqual(['24px']);
    expect(fontSizes(v, 'demo.s9/2')).toEqual(['9px']);
  });

  it('texto trocado pelo mundo numa caixa de fala continua com a escala', () => {
    const v = mount(slide(), { textScale: 2 });
    v.get('demo.s9/1')?.setText('outro');
    expect(v.get('demo.s9/1')?.el.textContent).toContain('outro');
    expect(fontSizes(v, 'demo.s9/1')).toEqual(['48px']);
  });
});

/**
 * Layout FALSO e determinístico para o happy-dom (que não tem layout): o parágrafo (`.nv-p`) quebra em linhas de
 * `BOX_W` pt com cada letra de 0,5 × o corpo, cada linha com 1,2 × o corpo; a raiz (`.nv-slide`) mede o próprio
 * `style.width` (escala 1). Os DEGRAUS de quebra de linha são o que fazia o reajuste parar abaixo de 1.
 */
const BOX_W = 300;
function fakeLayout(): () => void {
  const proto = HTMLElement.prototype;
  const original = proto.getBoundingClientRect;
  const rect = (w: number, h: number): DOMRect =>
    ({ x: 0, y: 0, left: 0, top: 0, width: w, height: h, right: w, bottom: h, toJSON: () => ({}) }) as DOMRect;
  proto.getBoundingClientRect = function (this: HTMLElement): DOMRect {
    if (this.classList.contains('nv-slide')) return rect(Number.parseFloat(this.style.width) || 0, 540);
    if (this.classList.contains('nv-p')) {
      const span = [...this.querySelectorAll<HTMLElement>('span')].find((s) => s.style.fontSize !== '');
      const size = span ? Number.parseFloat(span.style.fontSize) : 0;
      const chars = (this.textContent ?? '').length;
      const lines = Math.max(1, Math.ceil((chars * size * 0.5) / BOX_W - 1e-9));
      return rect(BOX_W, lines * size * 1.2);
    }
    return original.call(this);
  };
  return () => {
    proto.getBoundingClientRect = original;
  };
}

describe('piso do reajuste com escala > 1 (W9, pedido 2 da P02)', () => {
  let restore: () => void = () => {};
  beforeEach(() => {
    restore = fakeLayout();
  });
  afterEach(() => restore());
  /** Caixa de 300 × 80 pt, corpo 24: 50 letras = 600 pt = 2 linhas (57,6 pt) — cabe JUSTA em 1; acima de 1, 3 linhas. */
  const one = (text: string): Slide => ({
    ...emptySlide('demo.s10'),
    objects: [box('demo.s10/1', body(text, 24, { role: 'dialogue' }))],
  });
  const px = (v: SlideView): number => Number.parseFloat(fontSizes(v, 'demo.s10/1')[0] ?? '0');

  it('a fala que cabia JUSTA no Normal fica no tamanho do Normal com Grande e Muito grande (nunca menor)', () => {
    for (const scale of [1.25, 1.5]) {
      const v = mount(one('x'.repeat(50)), { textScale: scale });
      expect(px(v), `escala ${scale}`).toBe(24);
    }
  });

  it('com espaço, cresce até a pedida; trocar a escala na hora (setTextScale) segue o piso', () => {
    const v = mount(one('x'.repeat(10)), { textScale: 1.25 });
    expect(px(v)).toBe(30);
    const tight = mount(one('x'.repeat(50)));
    expect(px(tight)).toBe(24);
    tight.setTextScale?.(1.5);
    expect(px(tight)).toBe(24);
  });

  it('o que já transbordava no Normal continua encolhendo até caber (o piso de antes)', () => {
    const v = mount(one('x'.repeat(80)), { textScale: 1.25 });
    const size = px(v);
    expect(size).toBeLessThan(24);
    const lines = Math.ceil((80 * size * 0.5) / BOX_W - 1e-9);
    expect(lines * size * 1.2).toBeLessThanOrEqual(80.5);
  });
});
