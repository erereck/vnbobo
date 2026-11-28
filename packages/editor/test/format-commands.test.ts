// @vitest-environment node
/**
 * E08 — comandos de FORMATAR (`doc/commands/format.ts`), puros, UM TESTE POR CAMPO do formato:
 * preenchimento (forma, imagem por baixo, grupo → folhas), contorno (mesclado por objeto), efeitos,
 * Alterar Forma (máscara na imagem), transparência e cores da imagem (`alpha`/`colorOps`),
 * Redefinir Imagem, texto alternativo, Caixa de Texto, plano de fundo ("Aplicar a todos") e
 * "Definir como Plano de Fundo" (+ Novo Slide herdando o cenário). Cada comando: válido +
 * integridade; desfazer devolve igual; imagem pronta (`raster`) fica `stale`.
 */
import type { Fill, ImageObject, ShapeObject, Slide } from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  backgroundCandidate,
  coversSlide,
  DEFAULT_LINE,
  formatTargets,
  resetPicture,
  setAltText,
  setAsBackground,
  setBackground,
  setEffects,
  setFill,
  setGeometry,
  setLine,
  setPicture,
  setTextBox,
} from '../src/doc/commands/format.ts';
import { derivationOrigin } from '../src/doc/commands/image-tools.ts';
import { insertImage } from '../src/doc/commands/insert.ts';
import { newSlide } from '../src/doc/commands/slides.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION, type Selection } from '../src/doc/selection.ts';
import { childrenOf, readObject } from '../src/doc/slide-view.ts';
import { docProblems, IMG, IMG2, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid();
const ctx = (selection: Selection = EMPTY_SELECTION): CommandContext => ({ selection, newUlid: ulid, now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, selection?: Selection) {
  const r = runCommand(doc, cmd, args, ctx(selection));
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const S1 = 'a.s1';
const TEXT_SHAPE = 'a.s1/11';
const PHOTO = 'a.s1/12';
const SOUND = 'a.s1/13';
const GROUP = 'a.s1/10';
const NESTED = 'a.s1/20';
const NESTED_SHAPE = 'a.s1/21';
const TOP = 'a.s1/30';

const shapeAt = (doc: EditorDoc, id: string, slide = S1) => readObject(doc, slide, id) as ShapeObject;
const imageAt = (doc: EditorDoc, id: string, slide = S1) => readObject(doc, slide, id) as ImageObject;

describe('preenchimento', () => {
  it('forma: sólido com transparência (#RRGGBBAA), gradiente, padrão, imagem e nenhum', () => {
    const doc = syntheticDoc();
    const fills: Fill[] = [
      { type: 'solid', color: '#FF000080' },
      {
        type: 'gradient',
        kind: 'linear',
        angle: 45,
        stops: [
          { pos: 0, color: '#FFFFFF' },
          { pos: 1, color: '#0070C0' },
        ],
      },
      { type: 'pattern', preset: 'pct50', fg: '#000000', bg: '#FFFFFF' },
      { type: 'image', image: { asset: IMG }, mode: 'stretch' },
      { type: 'none' },
    ];
    for (const fill of fills) {
      const r = run(doc, setFill, { slide: S1, ids: [TOP], fill });
      expect(shapeAt(r.doc, TOP).fill).toEqual(fill);
    }
  });

  it('imagem: preenchimento POR BAIXO; "Sem Preenchimento" tira a chave', () => {
    const doc = syntheticDoc();
    const r = run(doc, setFill, { slide: S1, ids: [PHOTO], fill: { type: 'solid', color: '#FFFFFF' } });
    expect(imageAt(r.doc, PHOTO).fill).toEqual({ type: 'solid', color: '#FFFFFF' });
    const r2 = run(r.doc, setFill, { slide: S1, ids: [PHOTO], fill: { type: 'none' } });
    expect('fill' in imageAt(r2.doc, PHOTO)).toBe(false);
    // já sem: nada muda (sem entrada na história)
    expect(runCommand(r2.doc, setFill, { slide: S1, ids: [PHOTO], fill: { type: 'none' } }, ctx()).patches).toEqual([]);
  });

  it('grupo: preenche as FOLHAS que aceitam (formas, imagem, áudio), não as áreas de toque/rótulos', () => {
    const doc = syntheticDoc();
    const targets = formatTargets(doc, S1, [GROUP], ['shape', 'image', 'media']).map((o) => o.id);
    expect(targets).toEqual([TEXT_SHAPE, PHOTO, SOUND, NESTED_SHAPE]);
    const fill = { type: 'solid', color: '#00B050' } as const;
    const r = run(doc, setFill, { slide: S1, ids: [GROUP], fill });
    expect(shapeAt(r.doc, TEXT_SHAPE).fill).toEqual(fill);
    expect(shapeAt(r.doc, NESTED_SHAPE).fill).toEqual(fill);
    expect(imageAt(r.doc, PHOTO).fill).toEqual(fill);
    expect(readObject(r.doc, S1, 'a.s1/14')).toEqual(readObject(doc, S1, 'a.s1/14'));
    expect(() => runCommand(doc, setFill, { slide: S1, ids: ['a.s1/14'], fill }, ctx())).toThrow(/forma ou imagem/);
  });

  it('forma com imagem pronta (raster) fica desatualizada (o render volta ao vetor)', () => {
    const doc = produce(syntheticDoc(), (d) => {
      const o = (d.slides[S1] as Slide).objects[1] as ShapeObject;
      o.raster = { asset: IMG, reason: 'decorativeFont' };
    });
    const r = run(doc, setFill, { slide: S1, ids: [TOP], fill: { type: 'solid', color: '#000000' } });
    expect(shapeAt(r.doc, TOP).raster).toEqual({ asset: IMG, reason: 'decorativeFont', stale: true });
  });
});

describe('contorno', () => {
  it('sem contorno antes: parte do padrão do Office; Espessura muda só a largura de cada um', () => {
    const doc = syntheticDoc();
    const r = run(doc, setLine, { slide: S1, ids: [TOP], line: { width: 3 } });
    expect(shapeAt(r.doc, TOP).line).toEqual({ ...DEFAULT_LINE, width: 3 });
    const red = { type: 'solid', color: '#FF0000' } as const;
    const r2 = run(r.doc, setLine, { slide: S1, ids: [TOP], line: { fill: red } });
    expect(shapeAt(r2.doc, TOP).line).toEqual({ width: 3, fill: red });
    const r3 = run(r2.doc, setLine, { slide: S1, ids: [TOP], line: { width: 6 } });
    expect(shapeAt(r3.doc, TOP).line).toEqual({ width: 6, fill: red });
  });

  it('tracejado, pontas, Sólido (tira o tracejado) e Sem Contorno (tira a chave)', () => {
    const doc = syntheticDoc();
    const r = run(doc, setLine, {
      slide: S1,
      ids: [TOP],
      line: { dash: 'dash', head: { type: 'oval' }, tail: { type: 'triangle', w: 'lg', len: 'lg' }, cap: 'round' },
    });
    expect(shapeAt(r.doc, TOP).line).toMatchObject({ dash: 'dash', head: { type: 'oval' }, cap: 'round' });
    const r2 = run(r.doc, setLine, { slide: S1, ids: [TOP], line: {}, unset: ['dash', 'head'] });
    expect(shapeAt(r2.doc, TOP).line?.dash).toBeUndefined();
    expect(shapeAt(r2.doc, TOP).line?.head).toBeUndefined();
    expect(shapeAt(r2.doc, TOP).line?.tail).toEqual({ type: 'triangle', w: 'lg', len: 'lg' });
    const r3 = run(r2.doc, setLine, { slide: S1, ids: [TOP], line: null });
    expect('line' in shapeAt(r3.doc, TOP)).toBe(false);
  });

  it('imagem também ganha contorno (moldura)', () => {
    const doc = syntheticDoc();
    const r = run(doc, setLine, { slide: S1, ids: [PHOTO], line: { width: 2 } });
    expect(imageAt(r.doc, PHOTO).line?.width).toBe(2);
  });
});

describe('efeitos', () => {
  it('sombra, brilho, bordas suaves e reflexo entram/saem; tudo fora = sem a chave', () => {
    const doc = syntheticDoc();
    const shadow = { color: '#00000066', blur: 4, dist: 3, dir: 45 };
    const r = run(doc, setEffects, {
      slide: S1,
      ids: [TOP],
      set: { outerShadow: shadow, glow: { color: '#FFC00099', radius: 8 } },
    });
    expect(shapeAt(r.doc, TOP).effects).toEqual({ outerShadow: shadow, glow: { color: '#FFC00099', radius: 8 } });
    const r2 = run(r.doc, setEffects, { slide: S1, ids: [TOP], set: { softEdge: { radius: 5 } }, unset: ['glow'] });
    expect(shapeAt(r2.doc, TOP).effects).toEqual({ outerShadow: shadow, softEdge: { radius: 5 } });
    const r3 = run(r2.doc, setEffects, { slide: S1, ids: [TOP], unset: ['outerShadow', 'softEdge'] });
    expect('effects' in shapeAt(r3.doc, TOP)).toBe(false);
  });
});

describe('Alterar Forma', () => {
  it('forma: troca o preset mantendo caixa/pintura/texto; imagem: máscara (rect tira)', () => {
    const doc = syntheticDoc();
    const r = run(doc, setGeometry, { slide: S1, ids: [TEXT_SHAPE], geometry: { preset: 'ellipse' } });
    const o = shapeAt(r.doc, TEXT_SHAPE);
    expect(o.geometry).toEqual({ preset: 'ellipse' });
    expect(o.text).toEqual(shapeAt(doc, TEXT_SHAPE).text);
    const r2 = run(doc, setGeometry, { slide: S1, ids: [PHOTO], geometry: { preset: 'ellipse' } });
    expect(imageAt(r2.doc, PHOTO).geometry).toEqual({ preset: 'ellipse' });
    const r3 = run(r2.doc, setGeometry, { slide: S1, ids: [PHOTO], geometry: { preset: 'rect' } });
    expect('geometry' in imageAt(r3.doc, PHOTO)).toBe(false);
  });
});

describe('imagem: transparência, cor, correções, redefinir', () => {
  it('Transparência 30 % = alpha 0,7; 0 % tira a chave', () => {
    const doc = syntheticDoc();
    const r = run(doc, setPicture, { slide: S1, ids: [PHOTO], alpha: 0.7 });
    expect(imageAt(r.doc, PHOTO).image).toEqual({ asset: IMG, alpha: 0.7 });
    const r2 = run(r.doc, setPicture, { slide: S1, ids: [PHOTO], alpha: null });
    expect(imageAt(r2.doc, PHOTO).image).toEqual({ asset: IMG });
  });

  it('Cor/Correções/Cor Transparente = colorOps na ordem; vazio tira a chave; o corte fica', () => {
    const doc = produce(syntheticDoc(), (d) => {
      const g = (d.slides[S1] as Slide).objects[0] as { children: ImageObject[] };
      (g.children[1] as ImageObject).image.crop = { l: 0.1, t: 0, r: 0, b: 0 };
    });
    const ops = [
      { op: 'grayscale' },
      { op: 'lum', bright: 0.2, contrast: -0.2 },
      { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' },
    ] as const;
    const r = run(doc, setPicture, { slide: S1, ids: [PHOTO], colorOps: ops });
    expect(imageAt(r.doc, PHOTO).image).toEqual({ asset: IMG, crop: { l: 0.1, t: 0, r: 0, b: 0 }, colorOps: ops });
    const r2 = run(r.doc, setPicture, { slide: S1, ids: [PHOTO], colorOps: [] });
    expect(imageAt(r2.doc, PHOTO).image).toEqual({ asset: IMG, crop: { l: 0.1, t: 0, r: 0, b: 0 } });
    expect(() => runCommand(doc, setPicture, { slide: S1, ids: [TOP], alpha: 0.5 }, ctx())).toThrow(/imagem/);
  });

  it('Redefinir Imagem: tira cor, transparência, contorno, efeitos, preenchimento e máscara; o corte fica', () => {
    const doc = produce(syntheticDoc(), (d) => {
      const g = (d.slides[S1] as Slide).objects[0] as { children: ImageObject[] };
      const img = g.children[1] as ImageObject;
      img.image = { asset: IMG, crop: { l: 0.1, t: 0, r: 0, b: 0 }, alpha: 0.5, colorOps: [{ op: 'grayscale' }] };
      img.line = { width: 2, fill: { type: 'solid', color: '#000000' } };
      img.effects = { glow: { color: '#FF0000', radius: 3 } };
      img.geometry = { preset: 'ellipse' };
      img.fill = { type: 'solid', color: '#FFFFFF' };
    });
    const r = run(doc, resetPicture, { slide: S1, ids: [PHOTO] });
    const o = imageAt(r.doc, PHOTO);
    expect(o.image).toEqual({ asset: IMG, crop: { l: 0.1, t: 0, r: 0, b: 0 } });
    for (const k of ['line', 'effects', 'geometry', 'fill']) expect(k in o).toBe(false);
  });

  it('Redefinir Imagem numa imagem DERIVADA volta à ORIGINAL (asset e SVG dela), sem as cores (gancho G11, W13 onda 1)', () => {
    const DERIVED = 'c3c3c3c3c3c3c3c3';
    const doc = produce(syntheticDoc(), (d) => {
      d.project.assets[DERIVED] = {
        ...JSON.parse(JSON.stringify(d.project.assets[IMG])),
        file: `assets/${DERIVED}.png`,
        origin: [derivationOrigin({ op: 'removeBackground', source: IMG, svg: IMG2 }, 'foto.png')],
      };
      const g = (d.slides[S1] as Slide).objects[0] as { children: ImageObject[] };
      const img = g.children[1] as ImageObject;
      img.image = { asset: DERIVED, crop: { l: 0.1, t: 0, r: 0, b: 0 }, colorOps: [{ op: 'grayscale' }] };
    });
    const r = run(doc, resetPicture, { slide: S1, ids: [PHOTO] });
    expect(imageAt(r.doc, PHOTO).image).toEqual({ asset: IMG, crop: { l: 0.1, t: 0, r: 0, b: 0 }, svg: IMG2 });
    // a original fora do projeto: fica a derivada (sem as cores), como antes do gancho
    const orphan = produce(doc, (d) => void delete d.project.assets[IMG]);
    const r2 = runCommand(orphan, resetPicture, { slide: S1, ids: [PHOTO] }, ctx());
    expect(imageAt(r2.doc, PHOTO).image).toEqual({ asset: DERIVED, crop: { l: 0.1, t: 0, r: 0, b: 0 } });
  });
});

describe('texto alternativo e Caixa de Texto', () => {
  it('texto alternativo (espaços normalizados; vazio tira)', () => {
    const doc = syntheticDoc();
    const r = run(doc, setAltText, { slide: S1, id: PHOTO, alt: '  Parque \n à tarde ' });
    expect(imageAt(r.doc, PHOTO).alt).toBe('Parque à tarde');
    const r2 = run(r.doc, setAltText, { slide: S1, id: PHOTO, alt: '' });
    expect('alt' in imageAt(r2.doc, PHOTO)).toBe(false);
  });

  it('margens (só as pedidas), ancoragem, quebra e centralizar horizontalmente', () => {
    const doc = syntheticDoc();
    const r = run(doc, setTextBox, {
      slide: S1,
      ids: [TEXT_SHAPE],
      insets: { l: 0, b: 10 },
      anchor: 'ctr',
      wrap: false,
    });
    expect(shapeAt(r.doc, TEXT_SHAPE).text).toMatchObject({
      insets: { l: 0, t: 3.6, r: 7.2, b: 10 },
      anchor: 'ctr',
      wrap: false,
    });
    const r2 = run(r.doc, setTextBox, { slide: S1, ids: [TEXT_SHAPE], anchorCenter: true });
    expect(shapeAt(r2.doc, TEXT_SHAPE).text?.anchorCenter).toBe(true);
    expect(() => runCommand(doc, setTextBox, { slide: S1, ids: [TOP], wrap: false }, ctx())).toThrow(/texto/);
  });
});

describe('plano de fundo', () => {
  it('slide atual (pela seleção) ou os escolhidos; "Aplicar a todos" = todos os slides, uma entrada', () => {
    const doc = syntheticDoc();
    const fill = { type: 'solid', color: '#202020' } as const;
    const r = run(doc, setBackground, { fill }, { slide: 'a.s2', slides: ['a.s2'], objects: [] });
    expect(r.doc.slides['a.s2']?.background).toEqual(fill);
    expect(r.doc.slides['a.s3']?.background).toEqual(doc.slides['a.s3']?.background);
    const img = { type: 'image', image: { asset: IMG2 }, mode: 'stretch' } as const;
    const all = run(doc, setBackground, { all: true, fill: img });
    for (const s of Object.values(all.doc.slides)) expect(s.background).toEqual(img);
  });

  it('"Aplicar a todos" com seção carregando: recusa', () => {
    const doc = syntheticDoc();
    const half: EditorDoc = { ...doc, loaded: { ...doc.loaded, 'b/principal': undefined as unknown as true } };
    delete (half.loaded as Record<string, unknown>)['b/principal'];
    expect(() => runCommand(half, setBackground, { all: true, fill: { type: 'none' } }, ctx())).toThrow(/carregar/);
  });
});

describe('Definir como Plano de Fundo', () => {
  it('cenário em tela cheia: vira o fundo do slide (com corte/cores), sai dos objetos, e o Ctrl+M herda', () => {
    const doc = syntheticDoc();
    // o cenário dos importados: imagem do tamanho do slide como 1º objeto
    const withScene = run(doc, insertImage, { slide: 'a.s2', asset: IMG2, box: { x: 0, y: 0, w: 960, h: 540 } });
    const sceneId = withScene.selection!.objects[0]!;
    const sorted = produce(withScene.doc, (d) => {
      const s = d.slides['a.s2'] as Slide;
      s.objects = [s.objects.at(-1)!, ...s.objects.slice(0, -1)];
      (s.objects[0] as ImageObject).image.colorOps = [{ op: 'grayscale' }];
    });
    expect(coversSlide(readObject(sorted, 'a.s2', sceneId)!, { w: 960, h: 540 })).toBe(true);
    expect(backgroundCandidate(sorted, 'a.s2', sceneId)).toEqual({ ok: true });
    const r = run(sorted, setAsBackground, { slide: 'a.s2', id: sceneId });
    expect(r.messages).toEqual([]);
    expect(r.doc.slides['a.s2']?.background).toEqual({
      type: 'image',
      image: { asset: IMG2, colorOps: [{ op: 'grayscale' }] },
      mode: 'stretch',
    });
    expect(readObject(r.doc, 'a.s2', sceneId)).toBeNull();
    expect(childrenOf(r.doc, 'a.s2', null).map((o) => o.id)).toEqual(['a.s2/2']);
    // Ctrl+M depois dele: o slide novo tem o MESMO cenário
    const m = run(r.doc, newSlide, { after: 'a.s2' });
    const created = m.selection!.slide!;
    expect(m.doc.slides[created]?.background).toEqual(r.doc.slides['a.s2']?.background);
  });

  it('imagem que não cobre o slide / não é a de baixo / animada: avisa o que mudou na aparência', () => {
    const doc = syntheticDoc();
    const ins = run(doc, insertImage, { slide: 'a.s2', asset: IMG, box: { x: 10, y: 10, w: 100, h: 100 } });
    const id = ins.selection!.objects[0]!;
    const r = run(ins.doc, setAsBackground, { slide: 'a.s2', id });
    expect(r.messages[0]).toMatch(/esticada/);
    expect(r.messages[0]).toMatch(/atrás de todos/);
    expect(r.selection?.objects).toEqual([]);
  });

  it('recusa: imagem dentro de grupo, forma', () => {
    const doc = syntheticDoc();
    expect(backgroundCandidate(doc, S1, PHOTO)).toMatchObject({ ok: false, why: expect.stringMatching(/Desagrupe/) });
    expect(() => runCommand(doc, setAsBackground, { slide: S1, id: PHOTO }, ctx())).toThrow(/Desagrupe/);
    expect(() => runCommand(doc, setAsBackground, { slide: S1, id: TOP }, ctx())).toThrow(/Só uma imagem/);
  });
});
