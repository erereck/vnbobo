import { validateProfile } from '@vnbobo/format';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PROFILES,
  NS,
  ZipReader,
  attr,
  attrBool,
  attrNum,
  bufferByteSource,
  child,
  children,
  descendants,
  elementsResolved,
  loadBuiltinProfile,
  parseXml,
  path,
  relsPartOf,
  resolvePartTarget,
  serializeXml,
  textContent,
  xmlHash,
  type BuiltinProfileId,
} from '../src/index.ts';

const SLIDE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}" xmlns:mc="${NS.mc}" xmlns:p159="${NS.p159}" xmlns:v="${NS.vml}" show="0">
  <p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:cNvPr id="4" name="Next"><a:hlinkClick r:id="" action="ppaction://macro?name=PassarDlg"/></p:cNvPr></p:nvSpPr>
      <p:txBody><a:p><a:r><a:rPr lang="pt-BR" sz="2000"/><a:t>Olá </a:t></a:r><a:br/><a:r><a:t>mundo</a:t></a:r></a:p></p:txBody>
    </p:sp>
    <mc:AlternateContent><mc:Choice Requires="v"><p:sp><p:nvSpPr><p:cNvPr id="9" name="vml"/></p:nvSpPr></p:sp></mc:Choice>
      <mc:Fallback><p:pic><p:nvPicPr><p:cNvPr id="10" name="TextBox2"/></p:nvPicPr></p:pic></mc:Fallback></mc:AlternateContent>
  </p:spTree></p:cSld>
  <mc:AlternateContent><mc:Choice Requires="p159"><p:transition advClick="0" advTm="0"><p159:morph option="byObject"/></p:transition></mc:Choice>
    <mc:Fallback><p:transition advClick="0" advTm="0"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>
</p:sld>`;

describe('XML (saxes + árvore)', () => {
  const root = parseXml(SLIDE);

  it('namespaces por URI, atributos e ordem preservada', () => {
    expect(root.uri).toBe(NS.p);
    expect(attrBool(root, 'show', true)).toBe(false);
    const tree = path(root, [NS.p, 'cSld'], [NS.p, 'spTree']);
    const sp = child(tree, NS.p, 'sp');
    const cNvPr = path(sp, [NS.p, 'nvSpPr'], [NS.p, 'cNvPr']);
    expect(attrNum(cNvPr, 'id')).toBe(4);
    expect(attr(cNvPr, 'name')).toBe('Next');
    const link = child(cNvPr, NS.a, 'hlinkClick');
    expect(attr(link, 'id', NS.r)).toBe('');
    expect(attr(link, 'action')).toBe('ppaction://macro?name=PassarDlg');
    expect(descendants(sp, NS.a, 't').map((t) => textContent(t))).toEqual(['Olá ', 'mundo']);
  });

  it('mc:AlternateContent: Choice entendida (p159) e Fallback para VML', () => {
    const resolved = elementsResolved(root);
    const transition = resolved.find((e) => e.local === 'transition');
    expect(transition && child(transition, NS.p159, 'morph')).toBeTruthy();
    const tree = path(root, [NS.p, 'cSld'], [NS.p, 'spTree']);
    const kids = tree ? elementsResolved(tree) : [];
    expect(kids.map((k) => k.local)).toEqual(['sp', 'pic']);
    expect(children(tree, NS.mc)).toHaveLength(1);
  });

  it('XML malformado lança', () => {
    expect(() => parseXml('<a><b></a>')).toThrow();
  });
});

describe('ZIP com acesso aleatório', () => {
  const bytes = zipSync({
    '[Content_Types].xml': [strToU8('<Types/>'), { level: 0 }],
    'ppt/slides/slide1.xml': [strToU8(SLIDE), { level: 9 }],
    'ppt/media/image1.png': [new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { level: 0 }],
  });

  it('lista e lê entradas (store e deflate)', async () => {
    const zip = await ZipReader.open(bufferByteSource(bytes));
    expect(
      zip
        .entries()
        .map((e) => e.name)
        .sort(),
    ).toEqual(['[Content_Types].xml', 'ppt/media/image1.png', 'ppt/slides/slide1.xml']);
    expect(new TextDecoder().decode(await zip.read('ppt/slides/slide1.xml'))).toBe(SLIDE);
    expect([...(await zip.read('ppt/media/image1.png'))]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    await expect(zip.read('nao/existe')).rejects.toThrow();
    await zip.close();
  });

  it('rejeita o que não é ZIP', async () => {
    await expect(ZipReader.open(bufferByteSource(new Uint8Array(100)))).rejects.toThrow(/ZIP/);
  });

  it('resolve alvos de relação e parte de rels', () => {
    expect(resolvePartTarget('ppt/slides/slide1.xml', '../media/image1.png')).toBe('ppt/media/image1.png');
    expect(resolvePartTarget('ppt/slides/slide1.xml', '/ppt/media/a.png')).toBe('ppt/media/a.png');
    expect(resolvePartTarget('ppt/presentation.xml', 'slides/slide2.xml')).toBe('ppt/slides/slide2.xml');
    expect(relsPartOf('ppt/slides/slide1.xml')).toBe('ppt/slides/_rels/slide1.xml.rels');
  });
});

describe('perfis embutidos', () => {
  it.each(Object.keys(BUILTIN_PROFILES) as BuiltinProfileId[])('%s é válido e sem avisos', (id) => {
    const r = validateProfile(BUILTIN_PROFILES[id]);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(loadBuiltinProfile(id).id).toBe(id);
  });
});

describe('XML canônico (origin.raw e sourceHash)', () => {
  it('atributos ordenados, sem xmlns, sem espaço entre elementos; texto de a:t preservado', () => {
    const a = parseXml(
      `<a:sp3d xmlns:a="${NS.a}" prstMaterial="plastic" extrusionH="76200">\n  <a:bevelT w="38100" h="38100"/>\n</a:sp3d>`,
    );
    const b = parseXml(
      `<a:sp3d xmlns:a="${NS.a}" extrusionH="76200" prstMaterial="plastic"><a:bevelT h="38100" w="38100"/></a:sp3d>`,
    );
    expect(serializeXml(a)).toBe(
      '<a:sp3d extrusionH="76200" prstMaterial="plastic"><a:bevelT h="38100" w="38100"/></a:sp3d>',
    );
    expect(xmlHash(a)).toBe(xmlHash(b));
    expect(xmlHash(a)).toMatch(/^[0-9a-f]{16}$/);
    const t = parseXml(`<a:r xmlns:a="${NS.a}"><a:t>  dois  espaços &amp; &lt;x&gt;</a:t></a:r>`);
    expect(serializeXml(t)).toBe('<a:r><a:t>  dois  espaços &amp; &lt;x&gt;</a:t></a:r>');
  });
});

// Os testes de cada módulo do importador ficam nos arquivos do DONO:
// core-*.test.ts (T02), text-*.test.ts (T03), timing-*.test.ts (T04), logic-*.test.ts (T05).
