import {
  emptySlide,
  forEachObject,
  iterationUnits,
  worldBounds,
  type Geometry,
  type ImageObject,
  type Project,
  type Rect,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type TextBody,
} from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import section from '../../format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import {
  NEUTRAL_VISUAL,
  createStage,
  installFontCss,
  renderSlide,
  waitForSlideFonts,
  type AssetResolver,
  type RenderContext,
  type SlideView,
} from '../src/index.ts';
import { resolveGeometry } from '@vnbobo/geometry';
import { effectiveOverride, type ObjectNode } from '../src/node.ts';
import { BASE_CSS } from '../src/css.ts';
import { flattenPath, pointInFill, pointInPolylines, distanceToPolylines, shapeGeometry } from '../src/geometry.ts';
import type { LinkedHitResult } from '../src/hit.ts';
import { alignSplitLayout, autoNumberText, resetSplitLayout } from '../src/text.ts';
import { scene3dTransform } from '../src/effects.ts';
import { compoundInk } from '../src/paint.ts';

const PROJECT = project as unknown as Project;
const SECTION = section as unknown as SectionFile;

const requested: unknown[] = [];
const assets: AssetResolver = {
  imageUrl: (r, px) => {
    requested.push({ ref: r, px });
    return `/img/${r.asset}${r.colorOps ? '-ops' : ''}.png`;
  },
  mediaUrl: (a) => `/media/${a}`,
};

function ctx(extra: Partial<RenderContext> = {}): RenderContext {
  return { project: PROJECT, assets, mode: 'player', ...extra };
}

let host: HTMLElement;
const views: SlideView[] = [];

function mount(slide: Slide, extra: Partial<RenderContext> = {}): SlideView {
  const v = renderSlide(host, slide, ctx(extra));
  views.push(v);
  return v;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  requested.length = 0;
});

afterEach(() => {
  for (const v of views.splice(0)) v.dispose();
  host.remove();
});

// --------------------------------------------------------------------------
// Construtores de objetos sintéticos
// --------------------------------------------------------------------------

let seq = 100;
function nextId(): string {
  return `t.s1/${seq++}`;
}

function shape(p: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id: nextId(),
    name: 'Forma',
    kind: 'shape',
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#FF0000' },
    ...p,
  };
}

function image(p: Partial<ImageObject> = {}): ImageObject {
  return {
    id: nextId(),
    name: 'Imagem',
    kind: 'image',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    image: { asset: '0123456789abcdef' },
    ...p,
  };
}

function body(text: string, extra: Partial<TextBody> = {}): TextBody {
  return {
    insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: 't',
    wrap: true,
    autofit: 'none',
    paragraphs: [{ runs: [{ text, font: 'Comic Sans MS', size: 20, color: '#FFFFFF' }] }],
    ...extra,
  };
}

function slideWith(...objects: SceneObject[]): Slide {
  return { ...emptySlide('t.s1'), objects };
}

const click = { click: [{ do: 'next' as const }] };
const hover = { hover: [{ do: 'next' as const }] };

// --------------------------------------------------------------------------

describe('@vnbobo/render — montagem', () => {
  it('ambiente DOM (happy-dom) disponível e estado visual neutro é identidade', () => {
    expect(document.createElement('div')).toBeInstanceOf(HTMLElement);
    expect(NEUTRAL_VISUAL).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, rot: 0, opacity: 1, visible: null, clip: null });
  });

  it('fixture minimal: monta 4 slides; cada objeto vira um handle com o mesmo id', () => {
    expect(SECTION.slides).toHaveLength(4);
    for (const s of SECTION.slides) {
      const v = mount(s);
      const ids: string[] = [];
      forEachObject(s.objects, (o) => ids.push(o.id));
      expect([...v.objects.keys()].sort()).toEqual(ids.sort());
      for (const id of ids) {
        const h = v.get(id);
        expect(h?.id).toBe(id);
        expect(h?.el.dataset['nvId']).toBe(id);
        expect(v.root.contains(h?.el as Node)).toBe(true);
      }
      expect(v.root.parentElement).toBe(host);
      expect(v.root.style.width).toBe('960px');
      expect(v.root.style.height).toBe('540px');
    }
  });

  it('fundo: sólido em CSS, nenhum = preto, imagem/gradiente em SVG', () => {
    const solid = mount({ ...emptySlide('t.s2'), background: { type: 'solid', color: '#1F2A44' } });
    expect(solid.root.style.backgroundColor.toUpperCase()).toContain('1F2A44');
    const none = mount({ ...emptySlide('t.s3'), background: { type: 'none' } });
    expect(none.root.style.backgroundColor).toMatch(/#000000|rgb\(0, 0, 0\)/);
    const img = mount({
      ...emptySlide('t.s4'),
      background: { type: 'image', image: { asset: 'b0bddbff73a4d537' }, mode: 'stretch' },
    });
    expect(img.root.querySelector('.nv-bg rect')?.getAttribute('fill')).toMatch(/^url\(#/);
    expect(img.root.querySelector('.nv-defs pattern image')?.getAttribute('href')).toBe('/img/b0bddbff73a4d537.png');
  });

  it('sobreposição (pausa, `overlay`): sem fundo do slide — raiz transparente, nem cor, nem imagem, nem preto', () => {
    const overlay: Partial<RenderContext> = { overlay: true };
    const solid = mount({ ...emptySlide('t.s5'), background: { type: 'solid', color: '#FFFFFF' } }, overlay);
    expect(solid.root.style.backgroundColor).toBe('transparent');
    expect(solid.root.classList.contains('nv-overlay')).toBe(true);
    const none = mount({ ...emptySlide('t.s6'), background: { type: 'none' } }, overlay);
    expect(none.root.style.backgroundColor).toBe('transparent');
    const img = mount(
      { ...emptySlide('t.s7'), background: { type: 'image', image: { asset: 'b0bddbff73a4d537' }, mode: 'stretch' } },
      overlay,
    );
    expect(img.root.querySelector('.nv-bg')).toBeNull();
    expect(img.root.style.backgroundColor).toBe('transparent');
  });

  it('grupo com rot/flip: worldBounds do filho bate com baseBounds() (convenção de transform.ts)', () => {
    const child = shape({ x: 5, y: -5, w: 30, h: 40, rot: 90, flipH: true });
    const group: SceneObject = {
      id: nextId(),
      name: 'G',
      kind: 'group',
      x: 880,
      y: 470,
      w: 40,
      h: 30,
      rot: 30,
      flipV: true,
      children: [child],
    };
    const v = mount(slideWith(group));
    const expected = worldBounds([group, child]);
    const got = v.get(child.id)?.baseBounds();
    expect(got?.x).toBeCloseTo(expected.x, 6);
    expect(got?.y).toBeCloseTo(expected.y, 6);
    expect(got?.w).toBeCloseTo(expected.w, 6);
    expect(got?.h).toBeCloseTo(expected.h, 6);
    // DOM aninhado: o filho fica dentro do grupo, posicionado no referencial do grupo
    const g = v.get(group.id)?.el as HTMLElement;
    const c = v.get(child.id)?.el as HTMLElement;
    expect(g.contains(c)).toBe(true);
    expect(c.style.left).toBe('5px');
    expect(c.style.top).toBe('-5px');
    expect(c.style.transform).toBe('rotate(90deg) scale(-1, 1)');
    expect(g.style.transform).toBe('rotate(30deg) scale(1, -1)');
  });

  it('texto: parágrafos/trechos com fonte substituta na pilha CSS, tamanho em px = pt', () => {
    const s = shape({
      text: {
        ...body('Olá'),
        paragraphs: [
          {
            align: 'ctr',
            runs: [
              { text: 'Ana: ', font: 'Comic Sans MS', size: 20, bold: true, color: '#00B0F0' },
              { text: 'oi\nlinha 2', font: 'Comic Sans MS', size: 20, color: '#FFFFFF80' },
            ],
          },
          { runs: [], endStyle: { font: 'Comic Sans MS', size: 12, color: '#000000' } },
          { runs: [{ text: 'sem substituta', font: 'Trebuchet MS', size: 10, color: '#000000' }] },
        ],
      },
    });
    const v = mount(slideWith(s));
    const el = v.get(s.id)?.el as HTMLElement;
    const ps = el.querySelectorAll('.nv-p');
    expect(ps).toHaveLength(3);
    const runs = ps[0]?.querySelectorAll('.nv-r') as NodeListOf<HTMLElement>;
    expect(runs).toHaveLength(2);
    expect(runs[0]?.style.fontFamily).toContain('Comic Relief');
    expect(runs[0]?.style.fontFamily.indexOf('Comic Relief')).toBeLessThan(
      runs[0]?.style.fontFamily.indexOf('Comic Sans MS') as number,
    );
    expect(runs[0]?.style.fontSize).toBe('20px');
    expect(runs[0]?.style.fontWeight).toBe('700');
    expect(runs[1]?.style.color).toMatch(/rgba\(255, 255, 255, 0\.50?2?\)/);
    expect(runs[1]?.querySelectorAll('br')).toHaveLength(1);
    expect((ps[0] as HTMLElement).style.textAlign).toBe('center');
    // parágrafo vazio = espaço de largura zero com o endStyle (altura de linha certa)
    const empty = ps[1]?.querySelector('.nv-r') as HTMLElement;
    expect(empty.textContent).toBe('​');
    expect(empty.style.fontSize).toBe('12px');
    expect(empty.style.fontFamily).toContain('Comic Relief');
    // família sem substituição no projeto: fica a autorada + genérica (o build só publica as do projeto)
    expect((ps[2]?.querySelector('.nv-r') as HTMLElement).style.fontFamily).toBe('"Trebuchet MS", sans-serif');
    // retângulo de texto = caixa − margens
    const tx = el.querySelector('.nv-text') as HTMLElement;
    expect(tx.style.left).toBe('7.2px');
    expect(tx.style.width).toBe('85.6px');
    // kerning só com `kern` (padrão do PowerPoint: sem kerning)
    expect(runs[0]?.style.getPropertyValue('font-kerning')).toBe('none');
  });

  it('texto: âncora, sem quebra (wrap:false), espaçamento, tabulação padrão 72 pt, marcadores', () => {
    const s = shape({
      text: {
        ...body('x'),
        anchor: 'b',
        wrap: false,
        paragraphs: [
          {
            align: 'r',
            lineSpacing: { pct: 1.5 },
            spaceBefore: { pt: 6 },
            runs: [{ text: 'a\tb', font: 'Arial', size: 10, color: '#000000' }],
          },
          {
            tabSize: 36,
            bullet: { type: 'autoNum', scheme: 'arabicPeriod' },
            indent: -18,
            marginLeft: 18,
            runs: [{ text: 'um', font: 'Arial', size: 10, color: '#000000' }],
          },
          {
            bullet: { type: 'autoNum', scheme: 'arabicPeriod' },
            runs: [{ text: 'dois', font: 'Arial', size: 10, color: '#000000' }],
          },
        ],
      },
    });
    const v = mount(slideWith(s));
    const tx = v.get(s.id)?.el.querySelector('.nv-text') as HTMLElement;
    expect(tx.style.justifyContent).toBe('flex-end');
    expect(tx.classList.contains('nv-nowrap')).toBe(true);
    const ps = Array.from(tx.querySelectorAll('.nv-p')) as HTMLElement[];
    expect(ps[0]?.style.getPropertyValue('tab-size')).toBe('72px');
    expect(ps[1]?.style.getPropertyValue('tab-size')).toBe('36px');
    expect(ps[0]?.style.lineHeight).toBe('1.8');
    expect(ps[0]?.style.marginTop).toBe('6px');
    expect(ps[0]?.style.justifyContent).toBe('flex-end');
    expect(ps[0]?.querySelector('.nv-pi')).not.toBeNull();
    expect(ps[1]?.querySelector('.nv-bu')?.textContent).toBe('1.');
    expect(ps[2]?.querySelector('.nv-bu')?.textContent).toBe('2. ');
    expect(autoNumberText('romanUcParenR', 4)).toBe('IV)');
    expect(autoNumberText('alphaLcParenBoth', 28)).toBe('(ab)');
  });

  it('flipH não espelha texto (contra-espelho pela paridade acumulada)', () => {
    const a = shape({ flipH: true, text: body('A') });
    const b = shape({ flipV: true, text: body('B') });
    const inner = shape({ flipH: true, text: body('C') });
    const group: SceneObject = {
      id: nextId(),
      name: 'G',
      kind: 'group',
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      flipH: true,
      children: [inner],
    };
    const c = shape({ text: body('D') });
    const v = mount(slideWith(a, b, group, c));
    const tf = (id: string): string => (v.get(id)?.el.querySelector('.nv-text') as HTMLElement).style.transform;
    expect(tf(a.id)).toContain('scaleX(-1)');
    expect(tf(b.id)).toContain('scaleX(-1)'); // flipV · contra-espelho = 180°
    expect(tf(inner.id)).toBe(''); // dois espelhamentos se anulam
    expect(tf(c.id)).toBe('');
  });

  it('textParts(): letras agrupadas por palavra (iterationUnits); texto igual antes/depois de dividir', () => {
    const s = shape({
      text: {
        ...body(''),
        paragraphs: [
          {
            runs: [
              { text: 'Ana: ', font: 'Arial', size: 20, bold: true, color: '#00B0F0' },
              { text: 'Isto é\tuma fala.\nSegunda', font: 'Arial', size: 20, color: '#FFFFFF' },
            ],
          },
          { runs: [{ text: 'fim 👍🏽!', font: 'Arial', size: 20, color: '#FFFFFF' }] },
        ],
      },
    });
    const v = mount(slideWith(s));
    const h = v.get(s.id);
    const tx = h?.el.querySelector('.nv-text') as HTMLElement;
    const before = tx.textContent;
    const brBefore = tx.querySelectorAll('br').length;
    const parts = h?.textParts();
    expect(parts).not.toBeNull();
    const paragraphs = (s.text as TextBody).paragraphs;
    expect(parts?.letters).toHaveLength(iterationUnits(paragraphs, 'letter').length);
    expect(parts?.words).toHaveLength(iterationUnits(paragraphs, 'word').length);
    expect(parts?.paragraphs).toHaveLength(2);
    expect(parts?.background).toBe(h?.el.querySelector('.nv-paint'));
    expect(tx.textContent).toBe(before);
    expect(tx.querySelectorAll('br').length).toBe(brBefore);
    // cada letra está dentro de uma palavra; a 1ª palavra atravessa dois estilos? não ("Ana:" é um trecho)
    for (const l of parts?.letters ?? []) expect(l.closest('.nv-w')).not.toBeNull();
    expect(parts?.words[0]?.textContent).toBe('Ana:');
    expect(parts?.words.map((w) => w.textContent)).toContain('fala.');
    expect(parts?.letters.map((l) => l.textContent)).toContain('👍🏽');
    // estilos dos trechos preservados
    const firstLetterRun = parts?.letters[0]?.closest('.nv-r') as HTMLElement;
    expect(firstLetterRun.style.fontWeight).toBe('700');
    // idempotente
    expect(h?.textParts()).toBe(parts);
  });

  it('textParts(): palavra que atravessa trechos vira UM .nv-w com dois estilos', () => {
    const s = shape({
      text: {
        ...body(''),
        paragraphs: [
          {
            runs: [
              { text: 'ab', font: 'Arial', size: 10, color: '#FF0000' },
              { text: 'cd ef', font: 'Arial', size: 10, color: '#0000FF' },
            ],
          },
        ],
      },
    });
    const v = mount(slideWith(s));
    const parts = v.get(s.id)?.textParts();
    expect(parts?.words.map((w) => w.textContent)).toEqual(['abcd', 'ef']);
    expect(parts?.words[0]?.querySelectorAll('.nv-r')).toHaveLength(2);
    expect(parts?.letters).toHaveLength(6);
  });

  it('textParts(): grafema que atravessa trechos (marca combinante noutro estilo) é UMA letra', () => {
    const s = shape({
      text: {
        ...body(''),
        paragraphs: [
          {
            runs: [
              { text: 'ht', font: 'Arial', size: 10, color: '#FF0000' },
              { text: '̧́x́', font: 'Arial', size: 10, color: '#0000FF' },
            ],
          },
        ],
      },
    });
    const v = mount(slideWith(s));
    const tx = v.get(s.id)?.el.querySelector('.nv-text') as HTMLElement;
    const before = tx.textContent;
    const parts = v.get(s.id)?.textParts();
    const paragraphs = (s.text as TextBody).paragraphs;
    expect(parts?.letters).toHaveLength(iterationUnits(paragraphs, 'letter').length);
    expect(parts?.letters.map((l) => l.textContent)).toEqual(['h', 'ţ́', 'x́']);
    // a continuação mantém o estilo do próprio trecho, dentro da letra do trecho anterior
    const cont = parts?.letters[1]?.querySelector('span') as HTMLElement;
    expect(cont.textContent).toBe('̧́');
    expect(cont.style.color).toMatch(/#0000ff|rgb\(0, 0, 255\)/i);
    expect(tx.textContent).toBe(before);
  });

  it('textParts() sem layout (happy-dom): nenhuma quebra forçada nem margem', () => {
    const s = shape({ text: body('Isto é uma fala comprida') });
    const v = mount(slideWith(s));
    const h = v.get(s.id) as ObjectNode;
    h.textParts();
    expect(h.el.querySelectorAll('.nv-brk')).toHaveLength(0);
    expect(Array.from(h.el.querySelectorAll<HTMLElement>('.nv-w, .nv-ch')).some((e) => e.style.marginLeft)).toBe(false);
    expect((h.textLayout?.paragraphs[0] as HTMLElement).style.whiteSpace).toBe('');
  });

  it('alignSplitLayout: reproduz o layout medido do texto inteiro (quebras forçadas, alinhamento, kerning) e desfaz', () => {
    const s = shape({
      w: 300,
      text: {
        ...body(''),
        paragraphs: [{ align: 'ctr', runs: [{ text: 'ab cd-ef', font: 'Arial', size: 20, color: '#FFFFFF' }] }],
      },
    });
    const v = mount(slideWith(s));
    const h = v.get(s.id) as ObjectNode;
    const parts = h.textParts();
    const layout = h.textLayout;
    if (!parts || !layout) throw new Error('sem texto');
    const meta = (h as unknown as { splitMeta: Parameters<typeof alignSplitLayout>[1] }).splitMeta;
    expect(meta.map((l) => l.el.textContent)).toEqual(['a', 'b', 'c', 'd', '-', 'e', 'f']);
    const rect = (x: number, y: number, w = 10, hh = 20): DOMRect =>
      ({ left: x, top: y, right: x + w, bottom: y + hh, width: w, height: hh, x, y }) as DOMRect;
    // layout simulado: bloco de texto com escala 1 (px = pt)
    vi.spyOn(layout.el, 'getBoundingClientRect').mockReturnValue(rect(0, 0, layout.rect.w, 100));
    // texto inteiro: "ab cd-" na 1ª linha (centralizada, kerning a→b = −1) e "ef" na 2ª (quebra no hífen)
    const unsplit = {
      letters: [rect(100, 0), rect(110, 0), rect(125, 0), rect(135, 0), rect(145, 0), rect(50, 30), rect(61, 30)],
      bullets: new Map<number, DOMRect>(),
    };
    // letras inline-block alinhadas à esquerda, sem kerning
    const block = [rect(0, 0), rect(11, 0), rect(26, 0), rect(36, 0), rect(46, 0), rect(0, 30), rect(10, 30)];
    parts.letters.forEach((l, i) => vi.spyOn(l, 'getBoundingClientRect').mockReturnValue(block[i] as DOMRect));
    expect(alignSplitLayout(layout, meta, unsplit)).toBe(true);
    const [w1, w2] = parts.words as [HTMLElement, HTMLElement];
    const L = parts.letters;
    expect(w1.style.marginLeft).toBe('100px'); // 1ª letra da linha → na palavra
    expect(L[1]?.style.marginLeft).toBe('-1px'); // kerning
    expect(w2.style.marginLeft).toBe(''); // mesmo avanço
    expect(L[5]?.style.marginLeft).toBe('50px'); // começo da 2ª linha no meio da palavra
    expect(L[6]?.style.marginLeft).toBe('1px');
    // quebra forçada antes do "e", dentro da palavra (que fica inline)
    expect(L[5]?.previousSibling).toBeInstanceOf(HTMLBRElement);
    expect((L[5]?.previousSibling as HTMLElement).className).toBe('nv-brk');
    expect(w2.classList.contains('nv-wi')).toBe(true);
    const pe = layout.paragraphs[0] as HTMLElement;
    expect(pe.style.whiteSpace).toBe('pre');
    expect(pe.style.textAlign).toBe('left');
    // desfaz tudo
    resetSplitLayout(layout);
    expect(h.el.querySelectorAll('.nv-brk')).toHaveLength(0);
    expect(w1.style.marginLeft).toBe('');
    expect(L[5]?.style.marginLeft).toBe('');
    expect(w2.classList.contains('nv-wi')).toBe(false);
    expect(pe.style.whiteSpace).toBe('');
    expect(pe.style.textAlign).toBe('center');
    // marcador de parágrafo centralizado: volta à posição medida antes de posicionar a 1ª letra
    const bs = shape({
      text: {
        ...body(''),
        paragraphs: [
          {
            align: 'ctr',
            bullet: { type: 'char', char: '•' },
            runs: [{ text: 'xy', font: 'Arial', size: 20, color: '#FFFFFF' }],
          },
        ],
      },
    });
    const vb = mount(slideWith(bs));
    const hb = vb.get(bs.id) as ObjectNode;
    const pb = hb.textParts();
    const lb = hb.textLayout;
    if (!pb || !lb) throw new Error('sem texto');
    const bu = hb.el.querySelector('.nv-bu') as HTMLElement;
    vi.spyOn(lb.el, 'getBoundingClientRect').mockReturnValue(rect(0, 0, lb.rect.w, 100));
    vi.spyOn(bu, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 5));
    vi.spyOn(pb.letters[0] as HTMLElement, 'getBoundingClientRect').mockReturnValue(rect(95, 0));
    vi.spyOn(pb.letters[1] as HTMLElement, 'getBoundingClientRect').mockReturnValue(rect(106, 0));
    const metaB = (hb as unknown as { splitMeta: Parameters<typeof alignSplitLayout>[1] }).splitMeta;
    expect(
      alignSplitLayout(lb, metaB, { letters: [rect(105, 0), rect(115, 0)], bullets: new Map([[0, rect(90, 0, 5)]]) }),
    ).toBe(true);
    expect(bu.style.marginLeft).toBe('90px');
    expect(pb.words[0]?.style.marginLeft).toBe('10px');
    expect(pb.letters[1]?.style.marginLeft).toBe('-1px');
    resetSplitLayout(lb);
    expect(bu.style.marginLeft).toBe('');
    // texto com letras RTL fica de fora (a ordem visual não é a do texto)
    const rtl = shape({ text: body('سلام') });
    const vr = mount(slideWith(rtl));
    const hr = vr.get(rtl.id) as ObjectNode;
    hr.textParts();
    const lr = hr.textLayout;
    if (!lr) throw new Error('sem texto');
    vi.spyOn(lr.el, 'getBoundingClientRect').mockReturnValue(rect(0, 0, lr.rect.w, 100));
    const metaR = (hr as unknown as { splitMeta: Parameters<typeof alignSplitLayout>[1] }).splitMeta;
    expect(alignSplitLayout(lr, metaR, null)).toBe(false);
  });

  it('imagem: crop (inclusive negativo) e alpha; URL vem do AssetResolver com a referência inteira (colorOps)', () => {
    const a = image({
      image: {
        asset: 'aaaaaaaaaaaaaaaa',
        crop: { l: 0.25, t: 0, r: 0.25, b: 0.5 },
        alpha: 0.5,
        colorOps: [{ op: 'grayscale' }],
      },
    });
    const b = image({ image: { asset: 'bbbbbbbbbbbbbbbb', crop: { l: -0.5, t: 0, r: -0.5, b: 0 } } });
    const v = mount(slideWith(a, b));
    const ia = v.get(a.id)?.el.querySelector('img') as HTMLImageElement;
    expect(ia.getAttribute('src')).toBe('/img/aaaaaaaaaaaaaaaa-ops.png');
    expect(ia.style.width).toBe('200%');
    expect(ia.style.left).toBe('-50%');
    expect(ia.style.height).toBe('200%');
    expect(ia.style.top).toBe('0%');
    expect(ia.style.opacity).toBe('0.5');
    const ib = v.get(b.id)?.el.querySelector('img') as HTMLImageElement;
    expect(ib.style.width).toBe('50%');
    expect(ib.style.left).toBe('25%');
    const req = requested.find((r) => (r as { ref: { asset: string } }).ref.asset === 'aaaaaaaaaaaaaaaa') as {
      ref: unknown;
      px: unknown;
    };
    expect(req.ref).toEqual(a.image);
    expect(req.px).toEqual({ w: 100, h: 100 });
  });

  it('imagem com fill por baixo (áreas transparentes do PNG) e stretchInsets; máscara não retangular', () => {
    const a = image({
      fill: { type: 'solid', color: '#FFFFFF' },
      stretchInsets: { l: 0.1, t: 0.2, r: 0.1, b: 0 },
      line: { width: 2, fill: { type: 'solid', color: '#000000' } },
    });
    const b = image({
      geometry: { custom: { paths: [{ w: 10, h: 10, commands: [['M', 0, 0], ['L', 10, 0], ['L', 0, 10], ['Z']] }] } },
    });
    const v = mount(slideWith(a, b));
    const pa = v.get(a.id)?.el.querySelector('.nv-paint') as HTMLElement;
    const layers = Array.from(pa.children) as HTMLElement[];
    // ordem: preenchimento (svg) POR BAIXO, imagem, contorno por cima
    expect(layers[0]?.tagName.toLowerCase()).toBe('svg');
    expect(layers[0]?.querySelector('path')?.getAttribute('fill')).toBe('#FFFFFF');
    expect(layers[1]?.classList.contains('nv-imgbox')).toBe(true);
    expect(layers[2]?.querySelector('path')?.getAttribute('stroke')).toBe('#000000');
    const area = pa.querySelector('.nv-area') as HTMLElement;
    expect(area.style.left).toBe('10px');
    expect(area.style.top).toBe('20px');
    expect(area.style.width).toBe('80px');
    expect(area.style.height).toBe('80px');
    const bb = v.get(b.id)?.el.querySelector('.nv-imgbox') as HTMLElement;
    // geometria personalizada (via @vnbobo/geometry quando disponível; senão o retângulo)
    expect(bb.style.clipPath === '' || bb.style.clipPath.startsWith('path(')).toBe(true);
  });

  it('imagem com sombra interna: filtro pelo alfa numa camada em volta do recorte, com folga para o desfoque', () => {
    const photo = image({ w: 200, h: 100, effects: { innerShadow: { color: '#000000', blur: 100, dist: 0, dir: 0 } } });
    const oval = image({
      geometry: { preset: 'ellipse' },
      effects: { innerShadow: { color: '#000000', blur: 6, dist: 0, dir: 0 } },
    });
    const v = mount(slideWith(photo, oval));
    const pa = v.get(photo.id)?.el.querySelector('.nv-paint') as HTMLElement;
    const layer = pa.firstElementChild as HTMLElement;
    expect(layer.classList.contains('nv-imgfx')).toBe(true);
    expect(layer.firstElementChild?.classList.contains('nv-imgbox')).toBe(true);
    const fid = /url\(#(.+)\)/.exec(layer.style.filter)?.[1] as string;
    const f = v.root.querySelector(`[id="${fid}"]`) as SVGElement;
    expect(f.tagName.toLowerCase()).toBe('filter');
    expect(f.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')).toBe('50');
    // folga = 1,5 × blur + 1 = 151 pt fora da caixa (10 % sairia fraca): 75,5 % da largura, 151 % da altura
    expect(f.getAttribute('x')).toBe('-75.5%');
    expect(f.getAttribute('height')).toBe('402%');
    // máscara não retangular: o recorte fica DENTRO da camada do filtro (a sombra segue a elipse)
    const po = v.get(oval.id)?.el.querySelector('.nv-paint') as HTMLElement;
    const inner = po.querySelector('.nv-imgfx > .nv-imgbox') as HTMLElement;
    expect(inner.style.clipPath === '' || inner.style.clipPath.startsWith('path(')).toBe(true);
    expect((po.querySelector('.nv-imgfx') as HTMLElement).style.filter).toMatch(/^url\(#/);
  });

  it('contorno composto: faixas calibradas (thickThin = 3/5, 1/5, 1/5), por FORA na imagem, centrado na forma', () => {
    const black = { type: 'solid' as const, color: '#000000' };
    expect(compoundInk({ width: 18, fill: black, compound: 'thickThin' }, 'out')).toEqual([
      [expect.closeTo(7.2, 6), 18],
      [0, expect.closeTo(3.6, 6)],
    ]);
    expect(compoundInk({ width: 10, fill: black, compound: 'thickThin' }, 'ctr')).toEqual([
      [expect.closeTo(-1, 6), 5],
      [-5, expect.closeTo(-3, 6)],
    ]);
    expect(compoundInk({ width: 10, fill: black, compound: 'sng' }, 'ctr')).toBeNull();
    expect(compoundInk({ width: 0, fill: black, compound: 'dbl' }, 'ctr')).toBeNull();
    const framed = image({ line: { width: 18, fill: black, compound: 'thickThin', join: 'miter' } });
    const boxed = shape({ line: { width: 10, fill: black, compound: 'thickThin' } });
    const plain = shape({ geometry: { preset: 'line' }, line: { width: 10, fill: black, compound: 'thickThin' } });
    const v = mount(slideWith(framed, boxed, plain));
    const maskOf = (el: Element): SVGElement => {
      const id = /url\(#(.+)\)/.exec(el.getAttribute('mask') ?? '')?.[1] as string;
      return v.root.querySelector(`[id="${id}"]`) as SVGElement;
    };
    const strokes = (g: Element | null | undefined): string[] =>
      Array.from(g?.children ?? []).map((p) => `${p.getAttribute('stroke')}:${p.getAttribute('stroke-width')}`);
    // imagem: um traço de 36 (cobre 0..18 por fora) com máscara só do lado de FORA
    const fp = v.get(framed.id)?.el.querySelector('.nv-paint > svg:last-child path[mask]') as SVGElement;
    expect(fp.getAttribute('stroke')).toBe('#000000');
    expect(fp.getAttribute('stroke-width')).toBe('36');
    expect(fp.getAttribute('stroke-linejoin')).toBe('miter');
    const fm = maskOf(fp);
    expect(fm.children).toHaveLength(1);
    expect(strokes(fm.firstElementChild)).toEqual(['#FFFFFF:36', '#000000:14.4', '#FFFFFF:7.2']);
    expect(fm.firstElementChild?.getAttribute('stroke-linejoin') ?? 'miter').toBe('miter');
    const clipId = /url\(#(.+)\)/.exec(fm.firstElementChild?.getAttribute('clip-path') ?? '')?.[1] as string;
    // lado de fora = retângulo grande MENOS a área (par-ímpar)
    expect(v.root.querySelector(`[id="${clipId}"] path`)?.getAttribute('clip-rule')).toBe('evenodd');
    // forma: centrado (5 para cada lado); grossa atravessa o caminho, fina por dentro
    const bp = v.get(boxed.id)?.el.querySelector('path[mask]') as SVGElement;
    expect(bp.getAttribute('stroke-width')).toBe('10');
    const bm = maskOf(bp);
    expect(bm.children).toHaveLength(2);
    expect(strokes(bm.children[0])).toEqual(['#FFFFFF:10']);
    expect(strokes(bm.children[1])).toEqual(['#FFFFFF:10', '#000000:6', '#FFFFFF:2']);
    // a forma continua preenchida, sem contorno no caminho do preenchimento
    const fill = v.get(boxed.id)?.el.querySelector('.nv-svg path:not([mask])') as SVGElement;
    expect(fill.getAttribute('fill')).toBe('#FF0000');
    expect(fill.getAttribute('stroke')).toBeNull();
    // caminho aberto (sem dentro/fora): linha simples
    const lp = v.get(plain.id)?.el.querySelector('.nv-svg path') as SVGElement;
    expect(lp.getAttribute('mask')).toBeNull();
    expect(lp.getAttribute('stroke-width')).toBe('10');
  });

  it('forma: preenchimentos (sólido com alfa, gradiente, imagem, ladrilho em pt, padrão) e contorno', () => {
    const solid = shape({ fill: { type: 'solid', color: '#4472C400' } });
    const grad = shape({
      fill: {
        type: 'gradient',
        kind: 'linear',
        angle: 90,
        stops: [
          { pos: 0, color: '#FF0000' },
          { pos: 1, color: '#0000FF80' },
        ],
      },
    });
    const radial = shape({
      fill: {
        type: 'gradient',
        kind: 'radial',
        focus: { l: 0.5, t: 0.5, r: 0.5, b: 0.5 },
        stops: [
          { pos: 0, color: '#FFFFFF' },
          { pos: 1, color: '#000000' },
        ],
      },
    });
    const tiled = shape({
      w: 200,
      h: 100,
      fill: {
        type: 'image',
        image: { asset: 'cccccccccccccccc' },
        mode: 'tile',
        tile: { w: 30, h: 20, offsetX: 5, offsetY: 0, align: 'ctr', flip: 'x' },
      },
    });
    const patt = shape({ fill: { type: 'pattern', preset: 'wdUpDiag', fg: '#000000', bg: '#FFFFFF' } });
    const hair = shape({
      fill: { type: 'none' },
      line: { width: 0, fill: { type: 'solid', color: '#000000' }, dash: 'sysDash' },
    });
    const v = mount(slideWith(solid, grad, radial, tiled, patt, hair));
    const path = (id: string): SVGElement => v.get(id)?.el.querySelector('.nv-svg path') as SVGElement;
    expect(path(solid.id).getAttribute('fill')).toBe('#4472C4');
    expect(path(solid.id).getAttribute('fill-opacity')).toBe('0');
    const gid = /url\(#(.+)\)/.exec(path(grad.id).getAttribute('fill') ?? '')?.[1] as string;
    const g = v.root.querySelector(`[id="${gid}"]`) as SVGElement;
    expect(g.tagName.toLowerCase()).toBe('lineargradient');
    expect(Number(g.getAttribute('x1'))).toBeCloseTo(50);
    expect(Number(g.getAttribute('y1'))).toBeCloseTo(0);
    expect(Number(g.getAttribute('y2'))).toBeCloseTo(50);
    expect(g.querySelectorAll('stop')[1]?.getAttribute('stop-opacity')).toBe('0.502');
    const rid = /url\(#(.+)\)/.exec(path(radial.id).getAttribute('fill') ?? '')?.[1] as string;
    expect(v.root.querySelector(`[id="${rid}"]`)?.tagName.toLowerCase()).toBe('radialgradient');
    const tid = /url\(#(.+)\)/.exec(path(tiled.id).getAttribute('fill') ?? '')?.[1] as string;
    const pat = v.root.querySelector(`[id="${tid}"]`) as SVGElement;
    // ladrilho em pt: 30×20, espelhado em x (padrão 60×20), centralizado + deslocamento
    expect(pat.getAttribute('width')).toBe('60');
    expect(pat.getAttribute('height')).toBe('20');
    expect(pat.getAttribute('x')).toBe(String(100 - 15 + 5));
    expect(pat.getAttribute('y')).toBe(String(50 - 10));
    expect(pat.querySelectorAll('image')).toHaveLength(2);
    const pid = /url\(#(.+)\)/.exec(path(patt.id).getAttribute('fill') ?? '')?.[1] as string;
    expect(v.root.querySelector(`[id="${pid}"]`)?.tagName.toLowerCase()).toBe('pattern');
    // Line.width 0 = 1 px de TELA
    expect(path(hair.id).getAttribute('stroke-width')).toBe('1');
    expect(path(hair.id).getAttribute('vector-effect')).toBe('non-scaling-stroke');
    expect(path(hair.id).getAttribute('stroke-dasharray')).toBe('3 1');
    expect(path(hair.id).getAttribute('fill')).toBe('none');
  });

  it('efeitos: sombra/brilho como filtros; forma sem preenchimento nem contorno leva a sombra para o texto', () => {
    const a = shape({
      effects: {
        outerShadow: { color: '#00000066', blur: 4, dist: 3, dir: 90 },
        glow: { color: '#FF0000', radius: 6 },
      },
    });
    const b = shape({
      fill: { type: 'none' },
      text: body('sombra'),
      effects: { outerShadow: { color: '#000000', blur: 2, dist: 2, dir: 0 } },
    });
    const rot = shape({
      rot: 90,
      effects: { outerShadow: { color: '#000000', blur: 0, dist: 10, dir: 0, rotateWithShape: false } },
    });
    const v = mount(slideWith(a, b, rot));
    const fa = (v.get(a.id)?.el.querySelector('.nv-paint') as HTMLElement).style.filter;
    expect(fa).toContain('drop-shadow(0px 3px 4px rgba(0, 0, 0, 0.4))');
    expect(fa).toContain('drop-shadow(0 0 3px #FF0000)');
    expect((v.get(b.id)?.el.querySelector('.nv-paint') as HTMLElement).style.filter).toBe('');
    expect((v.get(b.id)?.el.querySelector('.nv-text') as HTMLElement).style.filter).toContain(
      'drop-shadow(2px 0px 2px #000000)',
    );
    // rotateWithShape:false: o deslocamento é descontado da rotação do objeto (fica para a direita na tela)
    const fr = (v.get(rot.id)?.el.querySelector('.nv-paint') as HTMLElement).style.filter;
    expect(fr).toMatch(/drop-shadow\(0px -10px 0px #000000\)/);
  });

  it('texto com gradiente: sombra/brilho do trecho viram drop-shadow do bloco (text-shadow escureceria o gradiente)', () => {
    const grad = {
      type: 'gradient' as const,
      kind: 'radial' as const,
      stops: [
        { color: '#3F88FF', pos: 0 },
        { color: '#8BB2FF', pos: 1 },
      ],
    };
    const shadow = { color: '#00000066', blur: 0, dist: 4, dir: 45, rotateWithShape: false };
    const title = shape({
      fill: { type: 'none' },
      text: {
        ...body(''),
        paragraphs: [
          {
            runs: [
              {
                text: 'Título',
                font: 'Arial',
                size: 54,
                color: '#3F88FF',
                fill: grad,
                outline: { width: 3, fill: { type: 'solid', color: '#FFFFFF' } },
                shadow,
                glow: { color: '#319DFF2E', radius: 25 },
              },
            ],
          },
        ],
      },
      effects: { outerShadow: { color: '#000000', blur: 2, dist: 2, dir: 0 } },
    });
    const plain = shape({
      text: {
        ...body(''),
        paragraphs: [{ runs: [{ text: 'fala', font: 'Arial', size: 20, color: '#FFFFFF', shadow }] }],
      },
    });
    const v = mount(slideWith(title, plain));
    const tx = v.get(title.id)?.el.querySelector('.nv-text') as HTMLElement;
    expect(tx.style.backgroundImage).toContain('radial-gradient');
    const span = tx.querySelector('.nv-r') as HTMLElement;
    expect(span.style.textShadow).toBe('');
    expect(span.style.color).toBe('transparent');
    // brilho (2×), sombra do trecho e, depois, a sombra da forma sem pintura
    expect(tx.style.filter).toBe(
      'drop-shadow(0 0 12.5px rgba(49, 157, 255, 0.18)) drop-shadow(0 0 12.5px rgba(49, 157, 255, 0.18)) ' +
        'drop-shadow(2.828px 2.828px 0px rgba(0, 0, 0, 0.4)) drop-shadow(2px 0px 2px #000000)',
    );
    // trecho de cor sólida continua com text-shadow
    expect((v.get(plain.id)?.el.querySelector('.nv-r') as HTMLElement).style.textShadow).toContain(
      'rgba(0, 0, 0, 0.4)',
    );
    expect((v.get(plain.id)?.el.querySelector('.nv-text') as HTMLElement).style.filter).toBe('');
  });

  it('folha base: sem ligaduras (como o PowerPoint) e letras divididas em fluxo para medir', () => {
    expect(BASE_CSS).toContain('font-variant-ligatures:none');
    expect(BASE_CSS).toContain('.nv-flow .nv-w,.nv-flow .nv-ch{display:inline;white-space:inherit}');
    expect(BASE_CSS).toContain('.nv-wi{display:inline}');
  });
});

describe('@vnbobo/render — estado do mundo, animação e ciclo de vida', () => {
  it('world overrides: hidden/visible, texto e posição aplicados na montagem; precedência ObjectId > identidade', () => {
    const hiddenBase = shape({ hidden: true });
    const byIdentity = shape({ identity: 'ep1:A12' });
    const both = shape({ identity: 'ep1:A12', text: body('original') });
    const moved = shape({ x: 10, y: 10 });
    const v = mount(slideWith(hiddenBase, byIdentity, both, moved), {
      world: {
        objects: {
          [hiddenBase.id]: { visible: true },
          [both.id]: { visible: true, text: 'novo' },
          [moved.id]: { x: 300, y: 200 },
        },
        identities: { 'ep1:A12': { visible: false } },
      },
    });
    expect(v.get(hiddenBase.id)?.el.style.visibility).toBe('');
    expect(v.get(byIdentity.id)?.el.style.visibility).toBe('hidden');
    expect(v.get(both.id)?.el.style.visibility).toBe('');
    expect(v.get(both.id)?.el.querySelector('.nv-text')?.textContent).toBe('novo');
    expect(v.get(moved.id)?.el.style.left).toBe('300px');
    expect(v.get(moved.id)?.baseBounds()).toMatchObject({ x: 300, y: 200, w: 100, h: 50 });
    expect(
      effectiveOverride(
        { objects: { a: { visible: false, text: 'x' } }, identities: { n: { visible: true } } },
        'a',
        'n',
      ),
    ).toEqual({ visible: false, text: 'x' });
    expect(effectiveOverride({ objects: {}, identities: { n: { text: 'y' } } }, 'b', 'n')).toEqual({ text: 'y' });
    expect(effectiveOverride({ objects: {}, identities: {} }, 'b')).toBeUndefined();
  });

  it('effectiveOverride usado pelo render (o do formato) mantém os resultados da referência (tabela congelada)', () => {
    // Resultados da antiga referência `effectiveOverride` de `runtime/src/core/state.ts` (conferidos em
    // 12/10/2026). Desde o fim da onda 1 o helper mora em `@vnbobo/format` (render e runtime usam o
    // mesmo); a tabela fica como regressão do comportamento.
    const world = {
      objects: {
        a: { visible: false, text: 'x', chapter: 'ep1' },
        b: { x: 10 },
        c: { image: 'aaaaaaaaaaaaaaaa' },
      },
      identities: { n: { visible: true, y: 5, chapter: 'ep2' }, m: { text: 'z' } },
    };
    const cases: [string, string | undefined, unknown][] = [
      ['a', 'n', { visible: false, y: 5, chapter: 'ep1', text: 'x' }],
      ['a', undefined, { visible: false, text: 'x', chapter: 'ep1' }],
      ['b', 'n', { visible: true, y: 5, chapter: 'ep2', x: 10 }],
      ['b', 'm', { text: 'z', x: 10 }],
      ['c', 'zz', { image: 'aaaaaaaaaaaaaaaa' }],
      ['d', 'n', { visible: true, y: 5, chapter: 'ep2' }],
      ['d', undefined, undefined],
    ];
    for (const [id, identity, expected] of cases)
      expect(effectiveOverride(world, id, identity), `${id}/${identity}`).toEqual(expected);
  });

  it('visible:false do mundo e visibleWhen falso vencem a timeline; visible:true tira o hidden base', () => {
    const a = shape();
    const b = shape({ visibleWhen: 'flag' });
    const c = shape({ hidden: true });
    let flag = false;
    const v = mount(slideWith(a, b, c), {
      world: { objects: { [a.id]: { visible: false } }, identities: {} },
      evaluate: () => flag,
    });
    const show = { ...NEUTRAL_VISUAL, visible: true };
    v.get(a.id)?.setVisual(show);
    v.get(b.id)?.setVisual(show);
    v.get(c.id)?.setVisual(show);
    expect(v.get(a.id)?.el.style.visibility).toBe('hidden');
    expect(v.get(b.id)?.el.style.visibility).toBe('hidden');
    expect(v.get(c.id)?.el.style.visibility).toBe('');
    // partes também não aparecem com o objeto oculto pelo mundo
    v.get(c.id)?.setVisual({ ...NEUTRAL_VISUAL, visible: null });
    expect(v.get(c.id)?.el.style.visibility).toBe('hidden');
    flag = true;
    v.refresh();
    expect(v.get(b.id)?.el.style.visibility).toBe('');
    v.get(a.id)?.setVisible(true);
    expect(v.get(a.id)?.el.style.visibility).toBe('');
  });

  it('setVisual: translação em pt do palco (convertida para o referencial do grupo), rotação somada, escala, opacidade, recorte; resetVisual', () => {
    const s = shape({ rot: 10, flipH: true });
    const child = shape({ x: 0, y: 0 });
    const group: SceneObject = {
      id: nextId(),
      name: 'G',
      kind: 'group',
      x: 100,
      y: 100,
      w: 100,
      h: 50,
      rot: 90,
      children: [child],
    };
    const v = mount(slideWith(s, group));
    const h = v.get(s.id);
    h?.setVisual({ tx: 5, ty: -3, sx: 2, sy: 0.5, rot: 20, opacity: 0.25, visible: true, clip: 'inset(0 50% 0 0)' });
    expect(h?.el.style.transform).toBe('translate(5px, -3px) rotate(30deg) scale(-2, 0.5)');
    expect(h?.el.style.opacity).toBe('0.25');
    expect(h?.el.style.clipPath).toBe('inset(0 50% 0 0)');
    const mb = h?.measuredBounds();
    expect(mb?.w).toBeGreaterThan(150);
    h?.resetVisual();
    expect(h?.el.style.transform).toBe('rotate(10deg) scale(-1, 1)');
    expect(h?.el.style.opacity).toBe('');
    expect(h?.el.style.clipPath).toBe('');
    // filho de grupo girado 90°: +10 pt em x no PALCO = −10 em y no referencial do grupo
    const ch = v.get(child.id);
    ch?.setVisual({ ...NEUTRAL_VISUAL, tx: 10 });
    expect(ch?.el.style.transform).toMatch(/^translate\(0px, -10px\)$/);
    const before = ch?.baseBounds() as { x: number; y: number };
    const after = ch?.measuredBounds() as { x: number; y: number };
    expect(after.x - before.x).toBeCloseTo(10, 6);
    expect(after.y - before.y).toBeCloseTo(0, 6);
  });

  it('setVisual em partes: letra visível com o objeto oculto pela timeline; nunca com o mundo escondendo', () => {
    const s = shape({ text: body('ab cd') });
    const w = shape({ text: body('xy') });
    const v = mount(slideWith(s, w), { world: { objects: { [w.id]: { visible: false } }, identities: {} } });
    const h = v.get(s.id);
    const parts = h?.textParts();
    h?.setVisual({ ...NEUTRAL_VISUAL, visible: false });
    const l0 = parts?.letters[0] as HTMLElement;
    h?.setVisual({ ...NEUTRAL_VISUAL, visible: true, sx: 0.5, sy: 0.5 }, l0);
    expect(l0.style.visibility).toBe('visible');
    expect(l0.style.transform).toBe('scale(0.5, 0.5)');
    h?.setVisual({ ...NEUTRAL_VISUAL, visible: false }, parts?.letters[1]);
    expect(parts?.letters[1]?.style.visibility).toBe('hidden');
    const hw = v.get(w.id);
    const pw = hw?.textParts();
    hw?.setVisual({ ...NEUTRAL_VISUAL, visible: true }, pw?.letters[0]);
    expect(pw?.letters[0]?.style.visibility).toBe('');
    h?.resetVisual();
    expect(l0.style.visibility).toBe('');
    expect(l0.style.transform).toBe('');
    // partBounds sem layout (happy-dom) cai no retângulo de texto (no palco)
    const r = h?.partBounds(l0);
    expect(r?.w).toBeCloseTo(100 - 14.4, 6);
  });

  it('parte visível NUNCA aparece com o mundo/visibleWhen ou um GRUPO ancestral escondendo (inclusive depois)', () => {
    const kid = shape({ text: body('ab') });
    const group: SceneObject = { id: nextId(), name: 'G', kind: 'group', x: 0, y: 0, w: 100, h: 50, children: [kid] };
    const solo = shape({ text: body('cd') });
    const v = mount(slideWith(group, solo), { world: { objects: { [group.id]: { visible: false } }, identities: {} } });
    const hk = v.get(kid.id);
    const lk = hk?.textParts()?.letters[0] as HTMLElement;
    // grupo oculto pelo mundo: a letra do filho herda (CSS `visible` furaria o `hidden` do grupo)
    hk?.setVisual({ ...NEUTRAL_VISUAL, visible: true }, lk);
    expect(lk.style.visibility).toBe('');
    // o grupo volta a aparecer: a letra passa a valer `visible`
    v.get(group.id)?.setVisible(true);
    expect(lk.style.visibility).toBe('visible');
    // grupo oculto pela TIMELINE também esconde as letras dos filhos
    v.get(group.id)?.setVisual({ ...NEUTRAL_VISUAL, visible: false });
    expect(lk.style.visibility).toBe('');
    v.get(group.id)?.resetVisual();
    expect(lk.style.visibility).toBe('visible');
    // letra já visível e o mundo esconde o PRÓPRIO objeto depois (antes ela continuava na tela)
    const hs = v.get(solo.id);
    const ls = hs?.textParts()?.letters[0] as HTMLElement;
    hs?.setVisual({ ...NEUTRAL_VISUAL, visible: false });
    hs?.setVisual({ ...NEUTRAL_VISUAL, visible: true }, ls);
    expect(ls.style.visibility).toBe('visible'); // typewriter sem fundo: objeto oculto pela timeline
    hs?.setVisible(false);
    expect(ls.style.visibility).toBe('');
    hs?.setVisible(true);
    expect(ls.style.visibility).toBe('visible');
  });

  it('oculto = content-visibility: hidden (conteúdo fora do estilo/layout); aparece = normal; partes pedidas = nunca pulado', () => {
    const cv = (h: { el: HTMLElement } | undefined): string =>
      h?.el.style.getPropertyValue('content-visibility') ?? '?';
    const shown = shape({ text: body('ab') });
    const base = shape({ hidden: true, text: body('cd') });
    const kid = shape({ text: body('ef') });
    const group: SceneObject = { id: nextId(), name: 'G', kind: 'group', x: 0, y: 0, w: 100, h: 50, children: [kid] };
    const typed = shape({ hidden: true, text: body('gh') });
    const v = mount(slideWith(shown, base, group, typed), {
      world: { objects: { [group.id]: { visible: false } }, identities: {} },
    });
    expect(cv(v.get(shown.id))).toBe('');
    expect(cv(v.get(base.id))).toBe('hidden');
    expect(cv(v.get(group.id))).toBe('hidden'); // o grupo oculto pula os filhos junto
    expect(cv(v.get(kid.id))).toBe(''); // o próprio filho é visível
    // a timeline mostra o objeto inteiro (entrada) → volta ao normal; esconde de novo → pulado
    v.get(base.id)?.setVisual({ ...NEUTRAL_VISUAL, visible: true });
    expect(cv(v.get(base.id))).toBe('');
    v.get(base.id)?.setVisual({ ...NEUTRAL_VISUAL, visible: false });
    expect(cv(v.get(base.id))).toBe('hidden');
    // mundo mostra o grupo
    v.get(group.id)?.setVisible(true);
    expect(cv(v.get(group.id))).toBe('');
    // typewriter sem fundo: as letras aparecem com o PRÓPRIO objeto oculto → não pode ser pulado
    const ht = v.get(typed.id);
    expect(cv(ht)).toBe('hidden');
    const letter = ht?.textParts()?.letters[0] as HTMLElement;
    expect(cv(ht)).toBe('');
    ht?.setVisual({ ...NEUTRAL_VISUAL, visible: true }, letter);
    expect(ht?.el.style.visibility).toBe('hidden');
    expect(letter.style.visibility).toBe('visible');
    // texto trocado (partes descartadas): volta a ser pulado até o próximo textParts()
    ht?.setText('ij');
    expect(cv(ht)).toBe('hidden');
    ht?.textParts();
    expect(cv(ht)).toBe('');
  });

  it('cópia do DOM de um objeto oculto (clone de módulo): leva visibility E content-visibility; mostrar = tirar as duas', () => {
    // contrato com quem copia o `.nv-o` (hospedeiro de módulos do T10: `ctx.obj(molde).clone()`):
    // o estado "oculto" de um `.nv-o` são exatamente DUAS propriedades inline. Trocar só a
    // `visibility` deixa a cópia pulada = nada desenhado (medido no Edge: 0 de 3 724 px).
    const tpl = shape({ hidden: true });
    const kid = shape();
    const off = shape({ hidden: true });
    const group: SceneObject = {
      id: nextId(),
      name: 'G',
      kind: 'group',
      hidden: true,
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      children: [kid, off],
    };
    const v = mount(slideWith(tpl, group));
    for (const id of [tpl.id, group.id]) {
      const copy = v.get(id)?.el.cloneNode(true) as HTMLElement;
      expect(copy.style.visibility).toBe('hidden');
      expect(copy.style.getPropertyValue('content-visibility')).toBe('hidden');
      // como a cópia deve aparecer (Pedido ao T10): tirar as duas da RAIZ da cópia
      copy.style.visibility = '';
      copy.style.removeProperty('content-visibility');
      expect(copy.style.cssText).not.toMatch(/visibility/);
    }
    // descendentes da cópia do grupo: o visível não tem nenhuma das duas; o oculto continua oculto
    const gcopy = v.get(group.id)?.el.cloneNode(true) as HTMLElement;
    const inCopy = (id: string): HTMLElement | null =>
      [...gcopy.querySelectorAll<HTMLElement>('.nv-o')].find((e) => e.dataset['nvId'] === id) ?? null;
    expect(inCopy(kid.id)?.style.cssText).not.toMatch(/visibility/);
    expect(inCopy(off.id)?.style.visibility).toBe('hidden');
    expect(inCopy(off.id)?.style.getPropertyValue('content-visibility')).toBe('hidden');
  });

  it('geometria resolvida memorizada: mesmo preset/caixa/ajustes = mesmo resultado; outra caixa ou ajuste = outro', () => {
    const a = shapeGeometry({ preset: 'roundRect', adjust: { adj: 20000 } }, 120, 40);
    expect(shapeGeometry({ preset: 'roundRect', adjust: { adj: 20000 } }, 120, 40)).toBe(a);
    expect(shapeGeometry({ preset: 'roundRect', adjust: { adj: 30000 } }, 120, 40)).not.toBe(a);
    expect(shapeGeometry({ preset: 'roundRect', adjust: { adj: 20000 } }, 121, 40)).not.toBe(a);
    expect(shapeGeometry({ preset: 'roundRect' }, 120, 40).paths[0]?.d).toBe(
      resolveGeometry({ preset: 'roundRect' }, 120, 40).paths[0]?.d,
    );
    // forma livre: por objeto de geometria e caixa
    const custom: Geometry = {
      custom: { paths: [{ w: 10, h: 10, commands: [['M', 0, 0], ['L', 10, 0], ['L', 0, 10], ['Z']] }] },
    };
    const c1 = shapeGeometry(custom, 50, 50);
    expect(shapeGeometry(custom, 50, 50)).toBe(c1);
    expect(shapeGeometry(custom, 60, 50).paths[0]?.d).not.toBe(c1.paths[0]?.d);
  });

  it('translação de partes do texto em pt do PALCO, pelo referencial do bloco (vert270, rotação do corpo, espelho)', () => {
    const vert = shape({ text: body('ab', { vert: 'vert270' }) });
    const rot = shape({ text: body('ab', { rot: 90 }) });
    const flip = shape({ flipH: true, text: body('ab') });
    const v = mount(slideWith(vert, rot, flip));
    const move = (id: string): string => {
      const h = v.get(id);
      const l = h?.textParts()?.letters[0] as HTMLElement;
      h?.setVisual({ ...NEUTRAL_VISUAL, tx: 10 }, l);
      return l.style.transform;
    };
    expect(move(vert.id)).toBe('translate(-10px, 0px)'); // bloco girado 180°: anda ao contrário
    expect(move(rot.id)).toBe('translate(0px, -10px)'); // bloco girado 90°: +x do palco = −y do bloco
    expect(move(flip.id)).toBe('translate(10px, 0px)'); // espelho × contra-espelho = identidade
    // o FUNDO (pintura) segue o referencial do objeto
    const hf = v.get(flip.id);
    const bg = hf?.textParts()?.background as HTMLElement;
    hf?.setVisual({ ...NEUTRAL_VISUAL, tx: 10 }, bg);
    expect(bg.style.transform).toBe('translate(-10px, 0px)');
  });

  it('setText/setImage/setPosition/setEnabled mudam o objeto montado', () => {
    const s = shape({ text: body('antes') });
    const img = image({ image: { asset: 'aaaaaaaaaaaaaaaa', crop: { l: 0.5, t: 0, r: 0, b: 0 } } });
    const v = mount(slideWith(s, img));
    const h = v.get(s.id);
    h?.textParts();
    h?.setText('depois\nlinha');
    expect(h?.el.querySelector('.nv-text')?.textContent).toBe('depoislinha');
    expect(h?.el.querySelectorAll('.nv-text br')).toHaveLength(1);
    expect(h?.textParts()?.letters).toHaveLength(11);
    const hi = v.get(img.id);
    hi?.setImage('dddddddddddddddd');
    const el = hi?.el.querySelector('img') as HTMLImageElement;
    expect(el.getAttribute('src')).toBe('/img/dddddddddddddddd.png');
    expect(el.style.width).toBe('100%');
    hi?.setPosition(12, 34);
    expect(hi?.el.style.left).toBe('12px');
    expect(hi?.baseBounds()).toMatchObject({ x: 12, y: 34 });
    h?.setEnabled(false);
    expect(h?.el.getAttribute('aria-disabled')).toBe('true');
    expect(h?.el.querySelector('.nv-c')?.classList.contains('nv-disabled')).toBe(true);
    h?.setEnabled(true);
    expect(h?.el.getAttribute('aria-disabled')).toBeNull();
  });

  it('setSize (PE23) refaz a caixa, a pintura e o texto do objeto montado', () => {
    const s = shape({ text: body('opção') });
    const v = mount(slideWith(s));
    const h = v.get(s.id) as ObjectNode | undefined;
    const paint = h?.paint;
    h?.setSize(s.w, 60);
    expect(h?.object.h).toBe(60);
    expect(h?.object.w).toBe(s.w);
    expect(s.h).not.toBe(60); // o objeto do formato não é mutado (cópia)
    expect(h?.el.style.height).toBe('60px');
    expect(h?.baseBounds()).toMatchObject({ h: 60 });
    expect(h?.paint).not.toBe(paint); // pintura refeita para a caixa nova
    expect(h?.el.querySelector('.nv-text')?.textContent).toBe('opção');
    const again = h?.paint;
    h?.setSize(s.w, 60); // igual: nada
    h?.setSize(0, -1); // inválida: nada
    expect(h?.paint).toBe(again);
    expect(h?.object.h).toBe(60);
  });

  it('raster não stale substitui vetor e texto; stale (ou setText) volta ao vetor', () => {
    const a = shape({
      text: body('Título'),
      raster: { asset: 'eeeeeeeeeeeeeeee', reason: 'decorativeFont', box: { x: -5, y: -5, w: 110, h: 60 } },
    });
    const b = shape({
      text: body('Título'),
      raster: { asset: 'eeeeeeeeeeeeeeee', reason: 'decorativeFont', stale: true },
    });
    const v = mount(slideWith(a, b));
    const ra = v.get(a.id)?.el.querySelector('.nv-raster') as HTMLImageElement;
    expect(ra.style.display).toBe('');
    expect(ra.style.left).toBe('-5px');
    expect(ra.getAttribute('src')).toBe('/img/eeeeeeeeeeeeeeee.png');
    expect((v.get(a.id)?.el.querySelector('.nv-paint') as HTMLElement).style.visibility).toBe('hidden');
    // texto continua no DOM (acessibilidade), invisível
    expect((v.get(a.id)?.el.querySelector('.nv-text') as HTMLElement).style.opacity).toBe('0');
    expect((v.get(b.id)?.el.querySelector('.nv-raster') as HTMLElement).style.display).toBe('none');
    v.get(a.id)?.setText('Outro');
    expect(ra.style.display).toBe('none');
    expect((v.get(a.id)?.el.querySelector('.nv-paint') as HTMLElement).style.visibility).toBe('');
    // hit test do raster usa a caixa do raster
    const v2 = mount(
      slideWith(
        shape({
          id: 't.s9/1',
          x: 100,
          y: 100,
          fill: { type: 'none' },
          on: click,
          raster: { asset: 'eeeeeeeeeeeeeeee', reason: 'manual', box: { x: -20, y: 0, w: 140, h: 50 } },
        }),
      ),
    );
    expect(v2.hitTest(85, 120)?.target.id).toBe('t.s9/1');
  });

  it('scene3d ortográfica = rotações sem perspectiva (afim); perspectiva = perspective(); preset sem a:rot', () => {
    const ortho = scene3dTransform({ camera: 'orthographicFront', lat: 340, lon: 0, rev: 0 }, 540) as string;
    expect(ortho).not.toContain('perspective');
    expect(ortho).toBe('rotateX(20deg)');
    // convenção calibrada: rotateZ(−rev) rotateX(−lat) rotateY(−lon); distância = (540/2)/tan(fov/2)
    const persp = scene3dTransform({ camera: 'perspectiveFront', lat: 0, lon: 30, rev: 0, fov: 45 }, 540) as string;
    expect(persp).toBe('perspective(651.838px) rotateY(-30deg)');
    expect(scene3dTransform({ camera: 'perspectiveContrastingLeftFacing', lat: 327.6, lon: 329, rev: 10 }, 540)).toBe(
      'perspective(651.838px) rotateZ(-10deg) rotateX(32.4deg) rotateY(31deg)',
    );
    expect(scene3dTransform({ camera: 'orthographicFront', lat: 0, lon: 0, rev: 0 }, 540)).toBeNull();
    // presets sem a:rot (valores calibrados nos renders do ep2)
    expect(scene3dTransform({ camera: 'isometricOffAxis2Left', lat: 0, lon: 0, rev: 0 }, 540)).toBe(
      'rotateX(-18deg) rotateY(-26deg)',
    );
    expect(scene3dTransform({ camera: 'isometricRightUp', lat: 0, lon: 0, rev: 0 }, 540)).toBe(
      'rotateX(-35.26deg) rotateY(45deg)',
    );
    // inclinação da horizontal projetada (ortográfica): y do eixo x = sin(ax)·sin(ay)
    const tilt = (css: string): number => {
      const ang = (fn: string): number => Number(new RegExp(`${fn}\\((-?[\\d.]+)deg\\)`).exec(css)?.[1] ?? 0);
      const rad = (d: number): number => (d * Math.PI) / 180;
      return Math.sin(rad(ang('rotateX'))) * Math.sin(rad(ang('rotateY')));
    };
    const cam = (lat: number, lon: number): string =>
      scene3dTransform({ camera: 'orthographicFront', lat, lon, rev: 0 }, 540) as string;
    expect(tilt(cam(15, 340))).toBeLessThan(0); // ep3 s132: a linha de base SOBE para a direita
    expect(tilt(cam(12.329, 347))).toBeLessThan(0); // cartas do ep1 s119 à esquerda: sobem
    expect(tilt(cam(12.329, 12))).toBeGreaterThan(0); // à direita: descem
    expect(
      tilt(scene3dTransform({ camera: 'isometricOffAxis2Left', lat: 0, lon: 0, rev: 0 }, 540) as string),
    ).toBeGreaterThan(0);
    expect(tilt(scene3dTransform({ camera: 'isometricRightUp', lat: 0, lon: 0, rev: 0 }, 540) as string)).toBeLessThan(
      0,
    );
    const s = shape({
      effects: { scene3d: { camera: 'orthographicFront', lat: 0, lon: 20, rev: 0 } },
      text: { ...body('3D'), scene3d: { camera: 'orthographicFront', lat: 10, lon: 0, rev: 0 } },
    });
    const group: SceneObject = {
      id: nextId(),
      name: 'Carta',
      kind: 'group',
      x: 0,
      y: 0,
      w: 50,
      h: 80,
      effects: { scene3d: { camera: 'isometricOffAxis2Right', lat: 12, lon: 12, rev: 0 } },
      children: [shape()],
    };
    const v = mount(slideWith(s, group));
    expect((v.get(s.id)?.el.querySelector('.nv-c') as HTMLElement).style.transform).toBe('rotateY(-20deg)');
    expect((v.get(s.id)?.el.querySelector('.nv-text') as HTMLElement).style.transform).toContain('rotateX(-10deg)');
    expect((v.get(group.id)?.el.querySelector('.nv-c') as HTMLElement).style.transform).toBe(
      'rotateX(-12deg) rotateY(-12deg)',
    );
  });

  it('sombra em perspectiva (sx/sy/kx/ky): camada própria por baixo, silhueta + escala/inclinação no ponto align', () => {
    const persp = { color: '#00CFFF', blur: 6, dist: 4, dir: 220, sy: 0.23, kx: 20, align: 'br' as const };
    const a = image({ x: 100, y: 100, w: 80, h: 100, effects: { outerShadow: { ...persp, rotateWithShape: false } } });
    const flipped = image({ x: 300, y: 100, w: 80, h: 100, flipH: true, effects: { outerShadow: { ...persp } } });
    const plain = image({ effects: { outerShadow: { color: '#000000', blur: 4, dist: 3, dir: 90 } } });
    const v = mount(slideWith(a, flipped, plain));
    const ea = v.get(a.id)?.el as HTMLElement;
    const sh = ea.querySelector('.nv-shadow') as HTMLElement;
    const paint = ea.querySelector('.nv-paint') as HTMLElement;
    // por baixo da pintura, cópia dela; a pintura não leva a sombra no filtro
    expect(sh.nextElementSibling).toBe(paint);
    expect(sh.querySelector('img')?.getAttribute('src')).toBe(paint.querySelector('img')?.getAttribute('src'));
    expect(sh.getAttribute('aria-hidden')).toBe('true');
    expect(paint.style.filter).toBe('');
    const fid = /url\(#(.+)\)/.exec(sh.style.filter)?.[1] as string;
    const f = v.root.querySelector(`[id="${fid}"]`) as SVGElement;
    expect(f.querySelector('feFlood')?.getAttribute('flood-color')).toBe('rgb(0, 207, 255)');
    expect(f.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')).toBe('3');
    // origem = canto inferior direito; M = S(1, 0,23)·K(20°): inclinação primeiro, depois escala
    const st = sh.firstElementChild as HTMLElement;
    expect(st.style.transformOrigin).toBe('80px 100px');
    const t = Math.tan((20 * Math.PI) / 180);
    expect(st.style.transform).toBe(
      `translate(-3.064px, -2.571px) matrix(1, 0, ${Math.round(t * 1000) / 1000}, 0.23, 0, 0)`,
    );
    // espelhado + rotateWithShape padrão (true): continua no referencial local, mas o deslocamento
    // e a matriz não são desfeitos
    const sf = v.get(flipped.id)?.el.querySelector('.nv-shadow > div') as HTMLElement;
    expect(sf.style.transformOrigin).toBe('80px 100px');
    // sombra comum continua como drop-shadow
    expect((v.get(plain.id)?.el.querySelector('.nv-paint') as HTMLElement).style.filter).toContain('drop-shadow');
    expect(v.get(plain.id)?.el.querySelector('.nv-shadow')).toBeNull();
    // trocar a imagem refaz a sombra; o hit test ignora a sombra
    v.get(a.id)?.setImage('dddddddddddddddd');
    expect(ea.querySelectorAll('.nv-shadow')).toHaveLength(1);
    expect((ea.querySelector('.nv-shadow img') as HTMLImageElement).getAttribute('src')).toBe(
      '/img/dddddddddddddddd.png',
    );
  });

  it('sombra em perspectiva com rotateWithShape:false num objeto girado: matriz e canto no referencial do slide', () => {
    const s = image({
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      rot: 90,
      effects: {
        outerShadow: { color: '#000000', blur: 0, dist: 0, dir: 0, sy: 0.5, align: 'br', rotateWithShape: false },
      },
    });
    const v = mount(slideWith(s));
    const sh = v.get(s.id)?.el.querySelector('.nv-shadow > div') as HTMLElement;
    // girado 90°: "baixo-direita" do slide = canto local (1, 0) → (100, 0); achatar y do slide = achatar x local
    expect(sh.style.transformOrigin).toBe('100px 0px');
    expect(sh.style.transform).toBe('matrix(0.5, 0, 0, 1, 0, 0)');
  });

  it('controles: campo de texto ligado a variável e rótulo com template; mídia com pôster', () => {
    const input: SceneObject = {
      id: nextId(),
      name: 'Nome',
      kind: 'control',
      x: 0,
      y: 0,
      w: 200,
      h: 30,
      control: { type: 'textInput', variable: 'nome', maxLength: 12, numeric: true },
    };
    const label: SceneObject = {
      id: nextId(),
      name: 'Dinheiro',
      kind: 'control',
      x: 0,
      y: 40,
      w: 200,
      h: 30,
      control: { type: 'label', text: '{money} C' },
    };
    const media: SceneObject = {
      id: nextId(),
      name: 'Som',
      kind: 'media',
      x: 0,
      y: 80,
      w: 30,
      h: 30,
      media: { asset: 'ffffffffffffffff', type: 'audio', hideWhenStopped: true, loop: true, volume: 0.5 },
      poster: { asset: '1111111111111111' },
    };
    let money = 10;
    const v = mount(slideWith(input, label, media), { interpolate: (t) => t.replace('{money}', String(money)) });
    const el = v.get(input.id)?.el.querySelector('input') as HTMLInputElement;
    expect(el.dataset['variable']).toBe('nome');
    expect(el.maxLength).toBe(12);
    expect(el.inputMode).toBe('numeric');
    expect(v.get(label.id)?.el.textContent).toBe('10 C');
    // rótulo SEM estilo: fonte padrão (a folha base zera a fonte no slide)
    const lab = v.get(label.id)?.el.querySelector('.nv-label') as HTMLElement;
    expect(lab.style.fontSize).toBe('16.5px');
    expect(lab.style.fontFamily).toContain('Arial');
    money = 25;
    v.refresh();
    expect(v.get(label.id)?.el.textContent).toBe('25 C');
    const m = v.get(media.id)?.media() as HTMLMediaElement;
    expect(m.tagName.toLowerCase()).toBe('audio');
    expect(m.getAttribute('src')).toBe('/media/ffffffffffffffff');
    expect(m.loop).toBe(true);
    expect((v.get(media.id)?.el.querySelector('.nv-paint') as HTMLElement).style.visibility).toBe('hidden');
    const ed = mount(slideWith({ ...input, id: 't.s7/1' }), { mode: 'editor' });
    expect((ed.get('t.s7/1')?.el.querySelector('input') as HTMLInputElement).disabled).toBe(true);
  });

  it('dispose remove tudo, para a mídia que ficou no slide e não deixa listeners', () => {
    const media: SceneObject = {
      id: nextId(),
      name: 'Vídeo',
      kind: 'media',
      x: 0,
      y: 0,
      w: 30,
      h: 30,
      // W19 (PPTX-11): o vídeo é quem ouve os eventos do 'ocultar quando parado' (o áudio com a opção nunca aparece)
      media: { asset: 'ffffffffffffffff', type: 'video', hideWhenStopped: true },
    };
    const carried: SceneObject = {
      id: nextId(),
      name: 'Carry',
      kind: 'media',
      x: 0,
      y: 0,
      w: 30,
      h: 30,
      media: { asset: 'ffffffffffffffff', type: 'audio', playAcrossSlides: 3 },
    };
    const loose: SceneObject = { ...carried, id: nextId(), name: 'Carry desanexado' };
    const v = renderSlide(host, slideWith(media, carried, loose, shape()), ctx());
    const m = v.get(media.id)?.media() as HTMLMediaElement;
    const c = v.get(carried.id)?.media() as HTMLMediaElement;
    const d = v.get(loose.id)?.media() as HTMLMediaElement;
    const pause = vi.spyOn(m, 'pause');
    const removeSpy = vi.spyOn(m, 'removeEventListener');
    // o runtime leva a mídia "entre slides" para o canal carry antes de descartar a visão
    const carry = document.createElement('div');
    document.body.appendChild(carry);
    carry.appendChild(c);
    const pauseCarried = vi.spyOn(c, 'pause');
    // ... ou só o DESANEXA: o render também a poupa (quem a pausa é o navegador — mídia fora do
    // documento para, pela especificação HTML; por isso o carry do T10 MOVE, não desanexa)
    d.remove();
    const pauseLoose = vi.spyOn(d, 'pause');
    v.dispose();
    expect(host.children).toHaveLength(0);
    expect(pause).toHaveBeenCalled();
    expect(m.getAttribute('src')).toBeNull();
    expect(removeSpy).toHaveBeenCalledTimes(5);
    expect(pauseCarried).not.toHaveBeenCalled();
    expect(c.getAttribute('src')).toBe('/media/ffffffffffffffff');
    expect(pauseLoose).not.toHaveBeenCalled();
    expect(d.getAttribute('src')).toBe('/media/ffffffffffffffff');
    expect(v.objects.size).toBe(0);
    expect(v.hitTest(1, 1)).toBeNull();
    v.dispose(); // idempotente
    carry.remove();
  });

  it('ready() resolve (imagens/fontes) mesmo sem decodificação disponível', async () => {
    const v = mount(slideWith(image(), shape({ text: body('x') })));
    await expect(v.ready()).resolves.toBeUndefined();
    expect(v.ready()).toBe(v.ready());
  });
});

describe('@vnbobo/render — teste de toque (regra normativa)', () => {
  it('forma sem preenchimento só no contorno/texto; imagem PNG transparente = caixa (ignora alfa); botão invisível (alfa 0) = área toda', () => {
    const outline = shape({
      id: 't.h1/1',
      x: 0,
      y: 0,
      w: 200,
      h: 100,
      fill: { type: 'none' },
      line: { width: 2, fill: { type: 'solid', color: '#000000' } },
      on: click,
    });
    const textOnly = shape({
      id: 't.h1/2',
      x: 300,
      y: 0,
      w: 200,
      h: 100,
      fill: { type: 'none' },
      text: body('clique'),
      on: click,
    });
    const png = image({ id: 't.h1/3', x: 0, y: 200, w: 100, h: 100, on: click });
    const invisible = shape({
      id: 't.h1/4',
      x: 300,
      y: 200,
      w: 100,
      h: 100,
      fill: { type: 'solid', color: '#4472C400' },
      on: click,
    });
    const v = mount(slideWith(outline, textOnly, png, invisible));
    expect(v.hitTest(100, 50)).toBeNull(); // meio da forma sem preenchimento
    expect(v.hitTest(1, 50)?.target.id).toBe('t.h1/1'); // contorno
    expect(v.hitTest(400, 50)?.target.id).toBe('t.h1/2'); // retângulo do texto
    expect(v.hitTest(300 + 2, 50)).toBeNull(); // na margem (fora do retângulo de texto)
    expect(v.hitTest(50, 250)?.target.id).toBe('t.h1/3');
    expect(v.hitTest(350, 250)?.target.id).toBe('t.h1/4');
    expect(v.hitTest(650, 250)).toBeNull();
  });

  it('objeto pintado SEM ação por cima tapa o de baixo com hover (caminho do labirinto) → null', () => {
    const wall = shape({ id: 't.h2/1', x: 0, y: 0, w: 300, h: 300, on: hover });
    const path = shape({ id: 't.h2/2', x: 100, y: 0, w: 50, h: 300, fill: { type: 'solid', color: '#FFFFFF' } });
    const v = mount(slideWith(wall, path));
    expect(v.hitTest(50, 50, { interaction: 'hover' })?.target.id).toBe('t.h2/1');
    expect(v.hitTest(120, 50, { interaction: 'hover' })).toBeNull();
    expect(v.hitTest(120, 50, { interaction: 'hover' })).toBeNull();
    // hit:'none' deixa passar
    const v2 = mount(slideWith(wall, { ...path, id: 't.h2/3', hit: 'none' }));
    expect(v2.hitTest(120, 50, { interaction: 'hover' })?.target.id).toBe('t.h2/1');
    // invisível (base ou pela timeline) é transparente
    const v3 = mount(slideWith(wall, { ...path, id: 't.h2/4', hidden: true }));
    expect(v3.hitTest(120, 50, { interaction: 'hover' })?.target.id).toBe('t.h2/1');
  });

  it('hyperlink do grupo vale para os filhos (target = grupo, painted = filho); filho com ação própria vence', () => {
    const a = shape({ id: 't.h3/2', x: 0, y: 0, w: 50, h: 50 });
    const b = shape({ id: 't.h3/3', x: 50, y: 0, w: 50, h: 50, on: { click: [{ do: 'prev' }] } });
    const group: SceneObject = {
      id: 't.h3/1',
      name: 'G',
      kind: 'group',
      x: 100,
      y: 100,
      w: 100,
      h: 50,
      on: click,
      children: [a, b],
    };
    const v = mount(slideWith(group));
    const r = v.hitTest(110, 110);
    expect(r?.painted.id).toBe('t.h3/2');
    expect(r?.target.id).toBe('t.h3/1');
    expect(v.hitTest(160, 110)?.target.id).toBe('t.h3/3');
    expect(v.hitTest(50, 50)).toBeNull(); // grupo não é pintado fora dos filhos
  });

  it('toque amplia SÓ clique < minTargetPt e só onde não há outro objeto pintado por cima/interativo; hover nunca', () => {
    const bg = image({ id: 't.h4/0', x: 0, y: 0, w: 960, h: 540 });
    const small = shape({ id: 't.h4/1', x: 100, y: 100, w: 10, h: 10, on: click });
    const big = shape({ id: 't.h4/2', x: 200, y: 100, w: 100, h: 100, on: click });
    const smallHover = shape({ id: 't.h4/3', x: 500, y: 100, w: 10, h: 10, on: hover });
    const near = shape({ id: 't.h4/4', x: 196, y: 100, w: 2, h: 2, on: click });
    const cover = shape({ id: 't.h4/5', x: 400, y: 300, w: 10, h: 10, on: click });
    const lid = shape({ id: 't.h4/6', x: 380, y: 280, w: 15, h: 15 });
    const v = mount(slideWith(bg, small, big, smallHover, near, cover, lid));
    const opts = { touch: true, minTargetPt: 30 };
    expect(v.hitTest(95, 95)).toBeNull(); // sem toque: nada
    expect(v.hitTest(95, 95, opts)?.target.id).toBe('t.h4/1'); // fundo sem interação por baixo não impede
    expect(v.hitTest(80, 80, opts)).toBeNull(); // fora da caixa ampliada (30 pt)
    expect(v.hitTest(503, 95, { ...opts, interaction: 'hover' })).toBeNull(); // hover nunca amplia
    expect(v.hitTest(205, 105, opts)?.target.id).toBe('t.h4/2'); // dentro do grande: ele mesmo
    expect(v.hitTest(201, 101, opts)?.target.id).toBe('t.h4/2'); // outro pintado interativo no ponto: não amplia o pequeno
    expect(v.hitTest(390, 290, opts)).toBeNull(); // objeto pintado POR CIMA (tampa) impede
    expect(v.hitTest(402, 312, opts)?.target.id).toBe('t.h4/5');
  });

  it('usa a pose animada atual (alvo em movimento); uiOnly no tapAnywhere; desabilitado tapa', () => {
    const mover = shape({ id: 't.h5/1', x: 0, y: 0, w: 50, h: 50, on: hover });
    const arrow = shape({ id: 't.h5/2', x: 900, y: 500, w: 40, h: 30, ui: true, on: click });
    const npc = shape({ id: 't.h5/3', x: 400, y: 200, w: 50, h: 50, on: click });
    const off = shape({ id: 't.h5/4', x: 600, y: 200, w: 50, h: 50, on: click, enabledWhen: 'false' });
    const under = shape({ id: 't.h5/5', x: 600, y: 200, w: 50, h: 50, on: click });
    const v = mount(slideWith(under, mover, arrow, npc, off), { evaluate: (e) => e !== 'false' });
    expect(v.hitTest(225, 25, { interaction: 'hover' })).toBeNull();
    v.get('t.h5/1')?.setVisual({ ...NEUTRAL_VISUAL, tx: 200 });
    expect(v.hitTest(225, 25, { interaction: 'hover' })?.target.id).toBe('t.h5/1');
    v.get('t.h5/1')?.setVisual({ ...NEUTRAL_VISUAL, tx: 200, visible: false });
    expect(v.hitTest(225, 25, { interaction: 'hover' })).toBeNull();
    v.get('t.h5/1')?.setVisual({ ...NEUTRAL_VISUAL, tx: 200, opacity: 0 });
    expect(v.hitTest(225, 25, { interaction: 'hover' })).toBeNull();
    expect(v.hitTest(420, 220)?.target.id).toBe('t.h5/3');
    expect(v.hitTest(420, 220, { uiOnly: true })).toBeNull();
    expect(v.hitTest(920, 510, { uiOnly: true })?.target.id).toBe('t.h5/2');
    expect(v.hitTest(620, 220)).toBeNull(); // desabilitado por cima tapa o de baixo
    v.get('t.h5/4')?.setEnabled(true);
    expect(v.hitTest(620, 220)).toBeNull(); // enabledWhen continua falso
  });

  it('uiOnly na AMPLIAÇÃO = regra do toque direto: `ui` num grupo ACIMA do dono não vale (Pedido 5 do T09)', () => {
    // Filho pequeno com clique próprio, SEM `ui`, dentro de um grupo `ui`: nem em cima nem perto.
    const kid = shape({ id: 't.h8/2', x: 0, y: 0, w: 10, h: 10, on: click });
    const uiGroup: SceneObject = {
      id: 't.h8/1',
      name: 'G',
      kind: 'group',
      x: 100,
      y: 100,
      w: 10,
      h: 10,
      ui: true,
      children: [kid],
    };
    // Grupo pequeno com o clique e o `ui` num FILHO: vale no toque direto e na ampliação.
    const leafUi = shape({ id: 't.h8/4', x: 0, y: 0, w: 10, h: 10, ui: true });
    const owner: SceneObject = {
      id: 't.h8/3',
      name: 'H',
      kind: 'group',
      x: 300,
      y: 100,
      w: 10,
      h: 10,
      on: click,
      children: [leafUi],
    };
    const v = mount(slideWith(uiGroup, owner));
    const opts = { touch: true, minTargetPt: 30, uiOnly: true };
    expect(v.hitTest(105, 105, { uiOnly: true })).toBeNull(); // em cima: o `ui` está acima do dono
    expect(v.hitTest(95, 95, opts)).toBeNull(); // perto: a ampliação segue a mesma regra (antes disparava)
    expect(v.hitTest(95, 95, { touch: true, minTargetPt: 30 })?.target.id).toBe('t.h8/2'); // sem uiOnly amplia
    expect(v.hitTest(305, 105, { uiOnly: true })?.target.id).toBe('t.h8/3');
    expect(v.hitTest(295, 95, opts)?.target.id).toBe('t.h8/3');
  });

  it('hotspot: nada desenhado, toque na caixa inteira (girada); controle = caixa', () => {
    const hs: SceneObject = {
      id: 't.h7/1',
      name: 'Área',
      kind: 'hotspot',
      x: 100,
      y: 100,
      w: 100,
      h: 20,
      rot: 90,
      on: click,
    };
    const ctl: SceneObject = {
      id: 't.h7/2',
      name: 'Rótulo',
      kind: 'control',
      x: 400,
      y: 100,
      w: 100,
      h: 30,
      control: { type: 'label', text: '' },
      on: click,
    };
    const v = mount(slideWith(hs, ctl));
    const el = v.get('t.h7/1')?.el as HTMLElement;
    expect(el.dataset['nvKind']).toBe('hotspot');
    expect(el.querySelector('svg, img, .nv-text')).toBeNull();
    // girado 90° em torno do centro (150, 110): ocupa x 140..160, y 60..160
    expect(v.hitTest(150, 70)?.target.id).toBe('t.h7/1');
    expect(v.hitTest(110, 110)).toBeNull();
    expect(v.hitTest(495, 125)?.target.id).toBe('t.h7/2');
  });

  it('gatilho de sequência interativa conta como clique', () => {
    const trig = shape({ id: 't.h6/1', x: 0, y: 0, w: 50, h: 50 });
    const s: Slide = { ...slideWith(trig), timeline: { main: [], interactive: [{ trigger: 't.h6/1', groups: [] }] } };
    const v = mount(s);
    expect(v.hitTest(10, 10)?.target.id).toBe('t.h6/1');
    expect(v.hitTest(10, 10, { interaction: 'hover' })).toBeNull();
  });

  /** Forma pintada SEM `on`, com "Título" + trechos com link INICIAR (clique/hover) e VOLTAR (clique). */
  function linkedShape(p: Partial<ShapeObject> = {}): ShapeObject {
    return shape({
      x: 0,
      y: 0,
      w: 300,
      h: 200,
      fill: { type: 'solid', color: '#000000' },
      text: {
        ...body(''),
        anchor: 'ctr',
        paragraphs: [
          { align: 'ctr', runs: [{ text: 'Título', font: 'Arial', size: 20, color: '#FFFFFF' }] },
          {
            align: 'ctr',
            runs: [
              {
                text: 'INICIAR',
                font: 'Arial',
                size: 20,
                color: '#0563C1',
                link: { click: [{ do: 'next' }], hover: [{ do: 'prev' }] },
              },
            ],
          },
          {
            align: 'ctr',
            runs: [
              {
                text: 'VOLTAR',
                font: 'Arial',
                size: 20,
                color: '#0563C1',
                link: { click: [{ do: 'goto', slide: 't.s9' }] },
              },
            ],
          },
        ],
      },
      ...p,
    });
  }

  /** Simula o layout do navegador: bloco de texto em escala 1 e os retângulos dos trechos com link. */
  function fakeLinkLayout(v: SlideView, id: string, first: Rect, second: Rect): void {
    const n = v.get(id) as ObjectNode;
    const tl = n.textLayout;
    if (!tl) throw new Error('sem texto');
    const r = (x: number, y: number, w: number, h: number): DOMRect =>
      ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y }) as DOMRect;
    // origem do bloco = canto do retângulo de texto (as medidas são relativas a ele)
    vi.spyOn(tl.el, 'getBoundingClientRect').mockReturnValue(r(tl.rect.x, tl.rect.y, tl.rect.w, tl.rect.h));
    const spans = Array.from(n.el.querySelectorAll<HTMLElement>('.nv-r[data-link]'));
    const [a, b] = [first, second];
    vi.spyOn(spans[0] as HTMLElement, 'getClientRects').mockReturnValue([
      r(a.x, a.y, a.w, a.h),
    ] as unknown as DOMRectList);
    vi.spyOn(spans[1] as HTMLElement, 'getClientRects').mockReturnValue([
      r(b.x, b.y, b.w, b.h),
    ] as unknown as DOMRectList);
  }

  it('link de TRECHO (Run.link): forma sem `on` → o trecho é o alvo; tapa fora dele; hover; uiOnly (sem layout)', () => {
    const under = shape({ id: 't.h8/0', x: 0, y: 0, w: 400, h: 300, on: click });
    const linked = linkedShape({ id: 't.h8/1' });
    const v = mount(slideWith(under, linked));
    // sem layout (happy-dom): o retângulo do texto inteiro vale para o 1º trecho com link
    const r = v.hitTest(150, 100) as LinkedHitResult;
    expect(r.painted.id).toBe('t.h8/1');
    expect(r.target.id).toBe('t.h8/1');
    expect(r.link).toEqual({ paragraph: 1, run: 0, actions: [{ do: 'next' }] });
    expect(v.hitTest(2, 100)).toBeNull(); // pintada, fora do texto (margem): a forma TAPA o de baixo
    expect(v.hitTest(350, 250)?.target.id).toBe('t.h8/0');
    expect((v.hitTest(150, 100, { interaction: 'hover' }) as LinkedHitResult).link?.actions).toEqual([{ do: 'prev' }]);
    expect(v.hitTest(150, 100, { uiOnly: true })).toBeNull(); // tapAnywhere: a forma não é `ui`
    const vu = mount(slideWith(linkedShape({ id: 't.h8/2', ui: true })));
    expect((vu.hitTest(150, 100, { uiOnly: true }) as LinkedHitResult).link?.run).toBe(0);
    // texto do mundo (`setText`) não tem links
    vu.get('t.h8/2')?.setText('outro');
    expect(vu.hitTest(150, 100)).toBeNull();
  });

  it('link de trecho com layout: área de cada trecho (INICIAR × VOLTAR), vence a ação da forma, espelho, ampliação no toque', () => {
    const first: Rect = { x: 100, y: 90, w: 60, h: 20 };
    const second: Rect = { x: 110, y: 115, w: 40, h: 20 };
    const own = linkedShape({ id: 't.h10/1', on: { click: [{ do: 'prev' }] } });
    const v = mount(slideWith(own));
    fakeLinkLayout(v, 't.h10/1', first, second);
    const at = (x: number, y: number, o?: Parameters<SlideView['hitTest']>[2]): LinkedHitResult | null =>
      v.hitTest(x, y, o) as LinkedHitResult | null;
    expect(at(130, 100)?.link?.paragraph).toBe(1); // INICIAR
    expect(at(130, 125)?.link?.actions).toEqual([{ do: 'goto', slide: 't.s9' }]); // VOLTAR
    // fora dos trechos: a ação da própria forma
    expect(at(50, 100)?.link).toBeUndefined();
    expect(at(50, 100)?.target.id).toBe('t.h10/1');
    // forma espelhada: o texto é contra-espelhado, os trechos ficam no mesmo lugar da tela
    const flipped = linkedShape({ id: 't.h10/2', flipH: true });
    const vf = mount(slideWith(flipped));
    fakeLinkLayout(vf, 't.h10/2', first, second);
    expect((vf.hitTest(130, 100) as LinkedHitResult).link?.paragraph).toBe(1);
    expect((vf.hitTest(170, 100) as LinkedHitResult | null)?.link).toBeUndefined();
    // pose animada: o trecho anda com o objeto
    vf.get('t.h10/2')?.setVisual({ ...NEUTRAL_VISUAL, tx: 40 });
    expect((vf.hitTest(170, 100) as LinkedHitResult).link?.paragraph).toBe(1);
    // ampliação no toque: VOLTAR (40 × 20) cresce para 40 pt de altura DENTRO da própria forma
    const plain = linkedShape({ id: 't.h10/3' });
    const vp = mount(slideWith(plain));
    fakeLinkLayout(vp, 't.h10/3', first, second);
    expect(vp.hitTest(130, 140)).toBeNull();
    const t = vp.hitTest(130, 140, { touch: true, minTargetPt: 40 }) as LinkedHitResult;
    expect(t.link?.paragraph).toBe(2);
    expect(t.target.id).toBe('t.h10/3');
    expect(vp.hitTest(130, 140, { touch: true, minTargetPt: 40, interaction: 'hover' })).toBeNull();
    expect(vp.hitTest(130, 140, { touch: true, minTargetPt: 40, uiOnly: true })).toBeNull();
    // ...e para uma caixa de texto sem preenchimento por cima de um fundo sem ação
    const bg = image({ id: 't.h10/9', x: 0, y: 0, w: 960, h: 540 });
    const box = linkedShape({ id: 't.h10/4', fill: { type: 'none' } });
    const vb = mount(slideWith(bg, box));
    fakeLinkLayout(vb, 't.h10/4', first, second);
    expect((vb.hitTest(130, 140, { touch: true, minTargetPt: 40 }) as LinkedHitResult).link?.paragraph).toBe(2);
  });

  // W19 (PPTX-11): o ÁUDIO com a opção nunca aparece no jogo (render-w19.test.ts); a regra 'parado/tocando' é a do vídeo
  it('vídeo hideWhenStopped parado é transparente ao toque; tocando, aparece e tapa', () => {
    const btn = shape({ id: 't.h9/1', x: 0, y: 0, w: 100, h: 100, on: click });
    const icon: SceneObject = {
      id: 't.h9/2',
      name: 'Vídeo',
      kind: 'media',
      x: 0,
      y: 0,
      w: 50,
      h: 50,
      media: { asset: 'ffffffffffffffff', type: 'video', hideWhenStopped: true },
      poster: { asset: '1111111111111111' },
    };
    const v = mount(slideWith(btn, icon));
    expect(v.hitTest(25, 25)?.target.id).toBe('t.h9/1');
    const m = v.get('t.h9/2')?.media() as HTMLMediaElement;
    Object.defineProperty(m, 'paused', { value: false, configurable: true });
    m.dispatchEvent(new Event('play'));
    expect(v.hitTest(25, 25)).toBeNull();
  });

  it('geometria com vários caminhos = UNIÃO (dobra do foldedCorner, olhos do smileyFace), também na máscara de imagem', () => {
    for (const preset of ['foldedCorner', 'smileyFace']) {
      const o = shape({ x: 0, y: 0, w: 200, h: 200, geometry: { preset }, on: click });
      const v = mount(slideWith(o));
      const per = resolveGeometry({ preset }, 200, 200)
        .paths.filter((p) => p.fill !== 'none')
        .map((p) => flattenPath(p.d));
      expect(per.length).toBeGreaterThan(1);
      let overlap = 0;
      let xorMiss = 0;
      for (let y = 1; y < 200; y += 4) {
        for (let x = 1; x < 200; x += 4) {
          if (per.filter((lines) => pointInPolylines(lines, x, y)).length < 2) continue;
          overlap++;
          if (!pointInPolylines(per.flat(), x, y)) xorMiss++; // a regra antiga (par-ímpar de tudo) errava aqui
          expect(v.hitTest(x, y)?.target.id, `${preset} (${x}, ${y})`).toBe(o.id);
          expect(pointInFill(per, x, y)).toBe(true);
        }
      }
      expect(overlap).toBeGreaterThan(0);
      expect(xorMiss).toBeGreaterThan(0);
    }
    const img = image({ geometry: { preset: 'smileyFace' } });
    const vi2 = mount(slideWith(img));
    const box = vi2.get(img.id)?.el.querySelector('.nv-imgbox') as HTMLElement;
    const id = /^url\(#([^)]+)\)$/.exec(box.style.clipPath)?.[1];
    expect(id).toBeTruthy();
    expect(vi2.root.querySelectorAll(`clipPath[id="${id}"] path`).length).toBeGreaterThan(1);
    // distância a uma polilinha de um ponto só (antes misturava distância e distância²)
    expect(distanceToPolylines(flattenPath('M10 10'), 13, 14)).toBeCloseTo(5, 6);
  });

  it('geometria de toque: caminho achatado (par-ímpar) e distância ao contorno', () => {
    const lines = flattenPath('M0 0 L100 0 L100 100 L0 100 Z M25 25 L75 25 L75 75 L25 75 Z');
    expect(pointInPolylines(lines, 10, 10)).toBe(true);
    expect(pointInPolylines(lines, 50, 50)).toBe(false); // furo
    expect(distanceToPolylines(lines, 50, -3)).toBeCloseTo(3, 6);
    const arc = flattenPath('M0 50 A50 50 0 0 1 100 50 Z');
    expect(pointInPolylines(arc, 50, 20)).toBe(true);
    expect(pointInPolylines(arc, 50, 60)).toBe(false);
    const rel = flattenPath('m10 10 h20 v20 h-20 z');
    expect(pointInPolylines(rel, 20, 20)).toBe(true);
    const curve = flattenPath('M0 0 C0 100 100 100 100 0 Q50 -50 0 0');
    expect(pointInPolylines(curve, 50, 50)).toBe(true);
  });
});

describe('@vnbobo/render — palco e fontes', () => {
  it('createStage: encaixa com faixas, converte coordenadas e limpa no destroy', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const stage = createStage(el, { stage: { w: 960, h: 540 } }, { letterboxColor: '#112233' });
    expect(stage.layer.parentElement).toBe(el);
    expect(stage.layer.style.width).toBe('960px');
    expect(el.style.backgroundColor.toUpperCase()).toContain('112233');
    const fit = stage.fit(800, 360);
    expect(fit.scale).toBeCloseTo(2 / 3, 6);
    expect(fit.offsetX).toBeCloseTo(80, 6);
    expect(stage.layer.style.transform).toBe('translate(80px, 0px) scale(0.667)');
    const p = stage.toStage(80 + 320, 180);
    expect(p.x).toBeCloseTo(480, 6);
    expect(p.y).toBeCloseTo(270, 6);
    stage.destroy();
    expect(el.children).toHaveLength(0);
    stage.destroy();
    el.remove();
  });

  it('installFontCss é idempotente por URL; waitForSlideFonts pede as faces SUBSTITUTAS', async () => {
    // cabeça desconectada: o happy-dom não tenta baixar o CSS (sem rede nos testes)
    const head = document.createElement('head');
    const other = {
      createElement: (t: string) => document.createElement(t),
      head,
      documentElement: head,
    } as unknown as Document;
    const p1 = installFontCss(other, 'game/fonts/fonts.css');
    const p2 = installFontCss(other, 'game/fonts/fonts.css');
    expect(p1).toBe(p2);
    expect(other.head.querySelectorAll('link[data-nv-fonts]')).toHaveLength(1);
    const link = other.head.querySelector('link[data-nv-fonts]') as HTMLLinkElement;
    link.dispatchEvent(new Event('load'));
    await expect(p1).resolves.toBeUndefined();
    link.remove();
    const loads: string[] = [];
    const fake = { load: (spec: string) => (loads.push(spec), Promise.resolve([])) };
    const doc = Object.create(document, { fonts: { value: fake } }) as Document;
    const s = slideWith(
      shape({
        text: {
          ...body(''),
          paragraphs: [
            {
              runs: [
                { text: 'a', font: 'Comic Sans MS', size: 20, bold: true, color: '#000000' },
                { text: 'b', font: 'Arial Rounded MT Bold', size: 20, color: '#000000' },
              ],
            },
          ],
        },
      }),
    );
    await waitForSlideFonts(doc, s, {
      fonts: {
        substitutions: {
          'Comic Sans MS': { family: 'Comic Relief', metricCompatible: true },
          'Arial Rounded MT Bold': { family: 'Nunito', metricCompatible: false, weight: 700 },
        },
      },
    });
    expect(loads.sort()).toEqual(['normal 700 16px "Comic Relief"', 'normal 700 16px "Nunito"']);
    await expect(waitForSlideFonts(document, s, PROJECT)).resolves.toBeUndefined();
  });
});
