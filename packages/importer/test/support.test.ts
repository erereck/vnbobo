import { describe, expect, it } from 'vitest';
import { NS, attr, child, path } from '../src/index.ts';
import { fakeImportContext, fakeShapeContext, fakeSlideContext, slideXml } from './support/context.ts';

describe('apoio de teste do importador', () => {
  it('monta SlideContext a partir de XML sintético, com relações e numeração do VBA', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const sctx = await fakeSlideContext({
      chapter: 'ep3',
      index: 7,
      sldId: 300,
      xml: slideXml('<p:sp><p:nvSpPr><p:cNvPr id="5" name="Next"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp>'),
      rels: [{ id: 'rId2', type: 'image', target: 'ppt/media/image1.png' }],
      parts: { 'ppt/media/image1.png': png },
      otherSlides: [{ index: 8, sldId: 301, hidden: true }],
    });
    expect(sctx.slideId).toBe('ep3.s300');
    expect(sctx.objectId(5)).toBe('ep3.s300/5');
    expect(sctx.file.slideIdByIndex(8)).toBe('ep3.s301');
    expect(sctx.rels.get('rId2')?.target).toBe('ppt/media/image1.png');
    const sp = child(path(sctx.xml, [NS.p, 'cSld'], [NS.p, 'spTree']), NS.p, 'sp');
    expect(attr(path(sp, [NS.p, 'nvSpPr'], [NS.p, 'cNvPr']), 'name')).toBe('Next');
    const id = sctx.file.ctx.assets.add(
      await sctx.file.pkg.read('ppt/media/image1.png'),
      { file: 'x.pptx', part: 'ppt/media/image1.png' },
      'image1.png',
    );
    expect(sctx.file.ctx.assets.get(id)?.mime).toBe('image/png');
    sctx.warn('effect.3d', 'teste');
    expect(sctx.file.ctx.warnings.list[0]).toMatchObject({ code: 'effect.3d', severity: 'warn', slideId: 'ep3.s300' });
    expect(fakeShapeContext(sctx).ancestors).toEqual([]);
  });

  it('contexto de importação usa o perfil genérico por padrão', () => {
    expect(fakeImportContext().options.profile.id).toBe('generic');
  });

  it('passos de projeto (defer) ficam registrados na ordem', () => {
    const ctx = fakeImportContext();
    ctx.defer('a', () => undefined);
    ctx.defer('b', () => undefined);
    expect(ctx.deferred.map((d) => d.label)).toEqual(['a', 'b']);
  });
});
