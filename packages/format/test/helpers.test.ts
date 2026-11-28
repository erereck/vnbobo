import { describe, expect, it } from 'vitest';
import {
  applyToPoint,
  assertValidProject,
  assertValidSectionFile,
  assetIdFromDigestHex,
  buildProjectIndex,
  collectAssetIds,
  emuToPt,
  fitStage,
  fnv1a64,
  forEachAction,
  formatColor,
  imageVariantKey,
  isMirrored,
  isObjectId,
  isSlideId,
  newUlid,
  objectId,
  objectMatrix,
  ooxmlAngleToDeg,
  parseColor,
  parseObjectId,
  parseSlideId,
  ptToCm,
  resolveSequential,
  round,
  slideId,
  slugify,
  stableStringify,
  withAlpha,
  worldBounds,
  type ActionKind,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

describe('IDs', () => {
  it('monta e analisa IDs de slide e objeto', () => {
    expect(slideId('ep1', 1873)).toBe('ep1.s1873');
    expect(objectId('ep1.s1873', 52)).toBe('ep1.s1873/52');
    expect(parseSlideId('ep1.s1873')).toEqual({ chapter: 'ep1', local: '1873', sldId: 1873 });
    expect(parseObjectId('ep1.s1873/52')).toEqual({ slide: 'ep1.s1873', local: '52', shapeId: 52 });
    expect(isSlideId('ep1.1873')).toBe(false);
    expect(isObjectId('ep1.s5')).toBe(false);
    expect(() => slideId('Ep 1', 1)).toThrow();
  });

  it('ULID: 26 caracteres, ordenável por tempo, aceito como ID local', () => {
    const rnd = (n: number): Uint8Array => new Uint8Array(n).fill(7);
    const a = newUlid(1_700_000_000_000, rnd);
    const b = newUlid(1_700_000_000_001, rnd);
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a < b).toBe(true);
    expect(isSlideId(`ep1.s${a}`)).toBe(true);
    expect(isObjectId(`ep1.s5/${b}`)).toBe(true);
  });

  it('slug sem acentos e asset id de digest', () => {
    expect(slugify('Ch 1 - Parte 2')).toBe('ch-1-parte-2');
    expect(slugify('Interseçãoquest')).toBe('intersecaoquest');
    expect(slugify('???')).toBe('x');
    expect(assetIdFromDigestHex('B0BDDBFF73A4D537ffff')).toBe('b0bddbff73a4d537');
  });
});

describe('unidades e cores', () => {
  it('converte EMU, ângulos e cm', () => {
    expect(emuToPt(12192000)).toBe(960);
    expect(emuToPt(6858000)).toBe(540);
    expect(ooxmlAngleToDeg(5400000)).toBe(90);
    expect(round(ptToCm(72), 2)).toBe(2.54);
    expect(round(-0.0001, 2)).toBe(0);
  });

  it('encaixa o palco com faixas', () => {
    expect(fitStage(800, 360, { w: 960, h: 540 })).toMatchObject({ scale: 360 / 540, offsetY: 0 });
    expect(fitStage(800, 360, { w: 960, h: 540 }).offsetX).toBeCloseTo(80);
  });

  it('cores hex com e sem alpha', () => {
    expect(parseColor('#4472C4')).toEqual({ r: 0x44, g: 0x72, b: 0xc4, a: 1 });
    expect(formatColor({ r: 0, g: 0, b: 0, a: 0.5 })).toBe('#00000080');
    expect(withAlpha('#4472C4', 0)).toBe('#4472C400');
    expect(formatColor({ r: 255, g: 255, b: 255, a: 1 })).toBe('#FFFFFF');
  });
});

describe('transformações (convenção de grupos)', () => {
  it('rotação de 90° em torno do centro', () => {
    const m = objectMatrix({ x: 100, y: 100, w: 40, h: 20, rot: 90 });
    const p = applyToPoint(m, { x: 0, y: 0 });
    expect(p.x).toBeCloseTo(130);
    expect(p.y).toBeCloseTo(90);
  });

  it('flipH espelha em torno do centro e é detectado como espelhado', () => {
    const m = objectMatrix({ x: 0, y: 0, w: 10, h: 10, flipH: true });
    expect(applyToPoint(m, { x: 0, y: 0 }).x).toBeCloseTo(10);
    expect(isMirrored(m)).toBe(true);
    expect(isMirrored(objectMatrix({ x: 0, y: 0, w: 10, h: 10, flipH: true, flipV: true }))).toBe(false);
  });

  it('filho de grupo girado: caixa no slide', () => {
    const group = { x: 100, y: 100, w: 100, h: 100, rot: 90 };
    const child = { x: 0, y: 0, w: 50, h: 100 };
    const b = worldBounds([group, child]);
    expect(b.x).toBeCloseTo(100);
    expect(b.y).toBeCloseTo(100);
    expect(b.w).toBeCloseTo(100);
    expect(b.h).toBeCloseTo(50);
  });
});

describe('hash', () => {
  it('FNV-1a 64 (vetor conhecido) e JSON estável', () => {
    expect(fnv1a64('')).toBe('cbf29ce484222325');
    expect(fnv1a64('a')).toBe('af63dc4c8601ec8c');
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: undefined }] })).toBe('{"a":[2,{"d":1}],"b":1}');
  });

  it('chave de variante só muda com operações de cor', () => {
    expect(imageVariantKey({ asset: 'b0bddbff73a4d537' })).toBe('b0bddbff73a4d537');
    const k = imageVariantKey({ asset: 'b0bddbff73a4d537', colorOps: [{ op: 'grayscale' }] });
    expect(k).toMatch(/^b0bddbff73a4d537-[0-9a-f]{16}$/);
  });
});

describe('índice do projeto e navegação sequencial', () => {
  const p = assertValidProject(loadMinimal().project);
  const s = assertValidSectionFile(loadMinimal().section);
  const index = buildProjectIndex(p);
  void s;

  it('next a partir de visível pula ocultos; a partir de oculto vai para o seguinte', () => {
    expect(resolveSequential(index, 'demo.s257', 'next')).toBe('demo.s259');
    expect(resolveSequential(index, 'demo.s258', 'next')).toBe('demo.s259');
    expect(resolveSequential(index, 'demo.s259', 'prev')).toBe('demo.s257');
    expect(resolveSequential(index, 'demo.s258', 'prev')).toBe('demo.s257');
    expect(resolveSequential(index, 'demo.s259', 'next')).toBeNull();
    expect(resolveSequential(index, 'demo.s257', 'first')).toBe('demo.s256');
    expect(resolveSequential(index, 'demo.s256', 'last')).toBe('demo.s259');
  });
});

describe('percorrer ações e assets', () => {
  it('visita ações aninhadas (challenge → giveItem → onFull)', () => {
    const s = assertValidSectionFile(loadMinimal().section);
    const kinds: ActionKind[] = [];
    for (const slide of s.slides) forEachAction(slide, (a) => kinds.push(a.do));
    expect(kinds).toEqual(
      expect.arrayContaining(['setVar', 'goto', 'next', 'giveItem', 'message', 'gameOver', 'if', 'save', 'endShow']),
    );
    expect(kinds.filter((k) => k === 'message')).toHaveLength(2);
  });

  it('coleta assets de imagem e de fundo', () => {
    const s = assertValidSectionFile(loadMinimal().section);
    const [s0, s1] = s.slides;
    expect([...collectAssetIds(s0 as never)]).toEqual(['b0bddbff73a4d537']);
    expect([...collectAssetIds(s1 as never)]).toEqual(['b0bddbff73a4d537']);
  });
});
