/**
 * W19 (3ª caça a bugs pelo uso real — conserto do grupo pipeline, 24/10/2026). XML SINTÉTICO (nada dos jogos).
 *
 * - PPTX-03: vídeo WMV (ASF) embutido importava como asset `other` SEM aviso. Agora `media.unsupportedFormat` no
 *   objeto, com o nome do formato (o `sniff` reconhece ASF/AVI/MIDI/AIFF).
 * - PPTX-04: o "Tocar som" das Configurações de Ação (`a:snd` no hyperlink) virava `unsupported` ("Disponível numa
 *   próxima versão" no jogo) e o relatório dizia "convertido"; o "Som" das Opções de Efeito (`p:subTnLst/p:audio/
 *   p:sndTgt`) sumia com um aviso de "detalhe de tempo aproximado". Agora o som do link é `{ do: 'sound' }` antes da
 *   ação e o do efeito é um objeto de áudio fora do palco tocado pelo efeito (`cmd playFrom`).
 */
import { validateProject, validateSlide, type MediaObject, type Slide } from '@vnbobo/format';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { putReturn } from '../src/actions/zoom.ts';
import { bufferByteSource, importProject as importCore } from '../src/core.ts';
import { NODE_DIGEST } from '../src/index.ts';
import { convertSlide } from '../src/pipeline.ts';
import { loadBuiltinProfile } from '../src/profiles/index.ts';
import { generatePptx } from './gen/pptx.ts';
import { XMLNS, fakeSlideContext, slideXml } from './support/context.ts';

const EMU = 12700;
const xfrm = (x: number, y: number, w: number, h: number): string =>
  `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
const rect = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
const sp = (id: number, name: string, nvExtra = ''): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}">${nvExtra}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(id * 50, 10, 40, 40)}${rect}<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></p:spPr></p:sp>`;

/** Bytes mínimos com a assinatura de cada formato. */
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const WAV = new Uint8Array([...ascii('RIFF'), 36, 0, 0, 0, ...ascii('WAVEfmt '), 16, 0, 0, 0, 1, 0, 1, 0]);
const MIDI = new Uint8Array([...ascii('MThd'), 0, 0, 0, 6, 0, 1, 0, 1, 0, 96]);
const ASF = new Uint8Array([
  0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c, 0, 0, 0, 0,
]);
const PNG = new Uint8Array([
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  0,
  0,
  0,
  13,
  ...ascii('IHDR'),
  0,
  0,
  0,
  4,
  0,
  0,
  0,
  4,
  8,
  6,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  ...ascii('IEND'),
  0,
  0,
  0,
  0,
]);

const RELS = [
  { id: 'rId5', type: 'audio', target: 'ppt/media/clique.wav' },
  { id: 'rId6', type: 'audio', target: 'ppt/media/tema.mid' },
];
const PARTS = { 'ppt/media/clique.wav': WAV, 'ppt/media/tema.mid': MIDI };

async function slideOf(inner: string, extra = '', more: Partial<Parameters<typeof fakeSlideContext>[0]> = {}) {
  const sctx = await fakeSlideContext({ xml: slideXml(inner, extra), rels: RELS, parts: PARTS, ...more });
  const slide = await convertSlide(sctx);
  const warnings = sctx.file.ctx.warnings.list;
  return { sctx, slide, warnings, codes: warnings.map((w) => w.code) };
}

const clickOf = (s: Slide, name: string) => s.objects.find((o) => o.name === name)?.on?.click;

describe('W19 PPTX-04 — "Tocar som" das Configurações de Ação', () => {
  it('a:snd no hyperlink vira { do: sound } ANTES da ação; o relatório diz "convertido" de verdade', async () => {
    const { slide, warnings, sctx } = await slideOf(
      sp(
        4,
        'Novo jogo',
        '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"><a:snd r:embed="rId5" name="D:\\pasta-do-jogo\\sons\\clique.wav"/></a:hlinkClick>',
      ) +
        sp(
          5,
          'Botão de Ação: Som 5',
          '<a:hlinkClick r:id="" action="ppaction://noaction"><a:snd r:embed="rId5" name="clique.wav"/></a:hlinkClick>',
        ),
    );
    const asset = slide.objects.find((o) => o.name === 'Novo jogo')?.on?.click?.[0];
    // sem o conserto: [{ do: 'unsupported', macro: 'a:snd' }, { do: 'next' }] — "Disponível numa próxima versão"
    expect(clickOf(slide, 'Novo jogo')).toEqual([
      { do: 'sound', asset: (asset as { asset: string }).asset },
      { do: 'next' },
    ]);
    expect(clickOf(slide, 'Botão de Ação: Som 5')).toEqual([
      { do: 'sound', asset: (asset as { asset: string }).asset },
    ]);
    expect(sctx.file.ctx.assets.get((asset as { asset: string }).asset)).toMatchObject({
      kind: 'audio',
      mime: 'audio/wav',
    });
    const sound = warnings.filter((w) => w.code === 'action.sound').map((w) => w.message);
    expect(sound).toEqual([
      'som ao clicar "clique.wav" convertido (toca antes da ação)',
      'som ao clicar "clique.wav" convertido (toca antes da ação)',
    ]);
    // o caminho do computador do autor (snd@name) não vai para o relatório
    expect(JSON.stringify(warnings)).not.toContain('pasta-do-jogo');
    expect(validateSlide(slide).ok).toBe(true);
  });

  it('"Parar o som anterior" (endSnd) → { do: sound, stopAll }; som em MIDI → sem som + media.unsupportedFormat', async () => {
    const { slide, warnings } = await slideOf(
      sp(4, 'Silêncio', '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide" endSnd="1"/>') +
        sp(
          5,
          'Tema',
          '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"><a:snd r:embed="rId6" name="tema.mid"/></a:hlinkClick>',
        ),
    );
    expect(clickOf(slide, 'Silêncio')).toEqual([{ do: 'sound', stopAll: true }, { do: 'next' }]);
    expect(clickOf(slide, 'Tema')).toEqual([{ do: 'next' }]);
    const w = warnings.find((x) => x.code === 'media.unsupportedFormat');
    expect(w?.message).toBe(
      'som ao clicar "tema.mid" em MIDI, que o navegador não toca: o clique fica sem som — troque por um MP3',
    );
    expect(warnings.some((x) => x.code === 'action.sound')).toBe(false);
  });
});

// --- timing: efeito de entrada com o "Som" das Opções de Efeito ----------------------------------------------
const audioNode = (rid: string, name: string, vol = 80000): string =>
  `<p:audio><p:cMediaNode vol="${vol}"><p:cTn id="99" fill="hold" display="0"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:endCondLst><p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst></p:cTn><p:tgtEl><p:sndTgt r:embed="${rid}" name="${name}"/></p:tgtEl></p:cMediaNode></p:audio>`;
const entrance = (sub: string): string =>
  `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>` +
  `<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst>` +
  `<p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
  `<p:par><p:cTn id="5" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" nodeType="withEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
  `<p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="4"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>` +
  `</p:childTnLst>${sub}</p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>` +
  `</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;

describe('W19 PPTX-04 — "Som" das Opções de Efeito (p:subTnLst/p:audio/p:sndTgt)', () => {
  it('vira um objeto de áudio fora do palco tocado pelo efeito (cmd playFrom); sem aviso de "aproximado"', async () => {
    const { slide, warnings, sctx } = await slideOf(
      sp(4, 'Título'),
      entrance(`<p:subTnLst>${audioNode('rId5', 'clique.wav')}</p:subTnLst>`),
    );
    const snd = slide.objects.find((o) => o.kind === 'media') as MediaObject | undefined;
    // sem o conserto: nenhum objeto de áudio e o aviso "p:subTnLst (nós de tempo secundários) sem campo no formato"
    expect(snd).toMatchObject({
      id: sctx.objectId(5),
      name: 'Som da animação: clique.wav',
      kind: 'media',
      hit: 'none',
      media: { type: 'audio', volume: 0.8, hideWhenStopped: true },
    });
    expect((snd?.x ?? 0) + (snd?.w ?? 0)).toBeLessThan(0); // fora do palco (à esquerda)
    const effect = slide.timeline?.main[0]?.effects[0];
    expect(effect?.target.object).toBe(sctx.objectId(4));
    expect(effect?.behaviors.at(-1)).toEqual({
      type: 'cmd',
      cmdType: 'call',
      cmd: 'playFrom(0.0)',
      delay: 0,
      dur: 1,
      target: { object: snd?.id },
    });
    expect(warnings.filter((w) => w.code === 'anim.approx')).toEqual([]);
    expect(validateSlide(slide).ok).toBe(true);
  });

  it('som em MIDI: sem objeto, aviso do formato, e o subTnLst continua avisado', async () => {
    const { slide, warnings } = await slideOf(
      sp(4, 'Título'),
      entrance(`<p:subTnLst>${audioNode('rId6', 'tema.mid')}</p:subTnLst>`),
    );
    expect(slide.objects.some((o) => o.kind === 'media')).toBe(false);
    expect(warnings.find((w) => w.code === 'media.unsupportedFormat')?.message).toContain(
      'som da animação "tema.mid" em MIDI',
    );
    expect(warnings.some((w) => w.code === 'anim.approx' && /subTnLst/.test(w.message))).toBe(true);
    expect(slide.timeline?.main[0]?.effects[0]?.behaviors.some((b) => b.type === 'cmd')).toBe(false);
  });

  it('dois efeitos com o mesmo som e volume usam UM objeto', async () => {
    const two = entrance(
      `<p:subTnLst>${audioNode('rId5', 'clique.wav')}${audioNode('rId5', 'clique.wav')}</p:subTnLst>`,
    );
    const { slide } = await slideOf(sp(4, 'Título'), two);
    expect(slide.objects.filter((o) => o.kind === 'media')).toHaveLength(1);
    expect(slide.timeline?.main[0]?.effects[0]?.behaviors.filter((b) => b.type === 'cmd')).toHaveLength(2);
  });
});

describe('W19 PPTX-03 — vídeo em Windows Media (WMV/ASF) embutido', () => {
  it('o objeto fica (o autor troca), mas com media.unsupportedFormat dizendo o formato e o que acontece no jogo', async () => {
    const pic = `<p:pic><p:nvPicPr><p:cNvPr id="7" name="filme antigo"/><p:cNvPicPr/><p:nvPr><a:videoFile r:link="rId8"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media r:embed="rId9"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="rId7"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(10, 10, 100, 80)}${rect}</p:spPr></p:pic>`;
    const { slide, warnings, sctx } = await slideOf(pic, '', {
      rels: [
        ...RELS,
        { id: 'rId7', type: 'image', target: 'ppt/media/poster.png' },
        { id: 'rId8', type: 'video', target: 'ppt/media/antigo.wmv' },
        { id: 'rId9', type: 'media', target: 'ppt/media/antigo.wmv' },
      ],
      parts: { ...PARTS, 'ppt/media/poster.png': PNG, 'ppt/media/antigo.wmv': ASF },
    });
    const m = slide.objects[0] as MediaObject;
    expect(m.kind).toBe('media');
    expect(sctx.file.ctx.assets.get(m.media.asset)).toMatchObject({ kind: 'other', mime: 'video/x-ms-asf' });
    // sem o conserto: nenhum aviso (o relatório nem tinha o grupo)
    const w = warnings.filter((x) => x.code === 'media.unsupportedFormat');
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ objectId: m.id });
    expect(w[0]?.message).toBe(
      'vídeo "antigo.wmv" em Windows Media (WMV/WMA), que o navegador não toca: no jogo aparece só a imagem parada e o site publicado não leva o arquivo — troque por um MP4',
    );
  });
});

// --- PPTX-05/10: Zoom de Seção com "Voltar ao Zoom" e Apresentação Personalizada ------------------------------
const NOW = (): Date => new Date('2026-10-24T00:00:00Z');
const PSEZ = 'http://schemas.microsoft.com/office/powerpoint/2016/sectionzoom';

/** 9 slides em 3 seções (1–3, 4–6, 7–9); no slide 1 um Zoom de Seção para a Parte 2 e dois links de apresentação personalizada. */
function zoomPptx(returnToParent: '1' | '0' = '1'): Uint8Array {
  const gen = generatePptx({
    slides: 9,
    sections: 3,
    seed: 5,
    audioEvery: 0,
    macroEvery: 0,
    urlEvery: 0,
    animations: false,
  });
  const files = unzipSync(gen.bytes);
  const s1 = strFromU8(files['ppt/slides/slide1.xml'] as Uint8Array);
  const zoom =
    `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:psez="${PSEZ}" Requires="psez">` +
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="50" name="Zoom de Seção 50"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="762000"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="${PSEZ}"><psez:sectionZm><psez:sectionZmObj sectionId="{00000001-0000-4000-8000-000000000000}"><psez:zmPr id="{1}" returnToParent="${returnToParent}" transitionDur="1000"/></psez:sectionZmObj></psez:sectionZm></a:graphicData></a:graphic></p:graphicFrame></mc:Choice>` +
    `<mc:Fallback><p:pic><p:nvPicPr><p:cNvPr id="50" name="Zoom de Seção 50"><a:hlinkClick r:id="rIdZ" action="ppaction://hlinksldjump"/></p:cNvPr><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId5"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="762000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></mc:Fallback></mc:AlternateContent>`;
  const link = (id: number, name: string, show: number): string =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"><a:hlinkClick r:id="" action="ppaction://customshow?id=${show}&amp;return=true"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${id * 10000}" y="0"/><a:ext cx="100000" cy="100000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>`;
  files['ppt/slides/slide1.xml'] = strToU8(
    s1.replace('</p:spTree>', `${zoom}${link(60, 'Galeria', 0)}${link(61, 'Créditos', 1)}</p:spTree>`),
  );
  const r1 = strFromU8(files['ppt/slides/_rels/slide1.xml.rels'] as Uint8Array);
  files['ppt/slides/_rels/slide1.xml.rels'] = strToU8(
    r1.replace(
      '</Relationships>',
      '<Relationship Id="rIdZ" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slide4.xml"/></Relationships>',
    ),
  );
  const pres = strFromU8(files['ppt/presentation.xml'] as Uint8Array);
  files['ppt/presentation.xml'] = strToU8(
    pres.replace(
      '<p:defaultTextStyle>',
      // "Galeria" = 6 e 2 (fora de sequência); "Créditos" = 7 e 8 (em sequência)
      '<p:custShowLst><p:custShow name="Galeria" id="0"><p:sldLst><p:sld r:id="rId105"/><p:sld r:id="rId101"/></p:sldLst></p:custShow>' +
        '<p:custShow name="Créditos" id="1"><p:sldLst><p:sld r:id="rId106"/><p:sld r:id="rId107"/></p:sldLst></p:custShow></p:custShowLst><p:defaultTextStyle>',
    ),
  );
  return zipSync(files);
}

async function importZoom(returnToParent: '1' | '0' = '1') {
  const r = await importCore({
    projectId: 'zoom',
    title: 'Zoom',
    profile: loadBuiltinProfile('generic'),
    sources: [
      { chapter: 'c1', title: 'Capítulo 1', name: 'zoom.pptx', bytes: bufferByteSource(zoomPptx(returnToParent)) },
    ],
    digest: NODE_DIGEST,
    now: NOW,
  });
  const slides = new Map(r.sections.flatMap((s) => s.slides).map((s) => [s.origin?.index ?? 0, s] as const));
  const S = (i: number): Slide => slides.get(i) as Slide;
  const obj = (i: number, name: string) => S(i).objects.find((o) => o.name === name);
  return { r, S, obj, warnings: r.report.warnings };
}

describe('W19 PPTX-05 — Zoom de Seção com "Voltar ao Zoom"', () => {
  it('o Zoom CHAMA a seção e o fim da seção VOLTA (a pilha vazia cai no "próximo" de sempre)', async () => {
    const { S, obj, r, warnings } = await importZoom();
    // sem o conserto: [{ do: 'goto', slide: s4 }] e o fim da seção seguia para a Parte 3
    expect(obj(1, 'Zoom de Seção 50')?.on?.click).toEqual([{ do: 'call', slide: S(4).id }]);
    // o último slide da seção (6): o toque e o "Seguir" (próximo) viram "Voltar"; os botões continuam recebendo o toque
    expect(S(6).advance).toMatchObject({ tapAnywhere: true, tapActions: [{ do: 'return' }] });
    expect(obj(6, 'Seguir')?.on?.click).toEqual([{ do: 'return' }]);
    expect(obj(6, 'Seguir')?.ui).toBe(true);
    expect(obj(6, 'Voltar ao começo')).toMatchObject({ ui: true, on: { click: [{ do: 'goto', slide: S(1).id }] } });
    // o meio da seção não muda
    expect(S(5).advance.tapAnywhere).toBeUndefined();
    expect(obj(5, 'Seguir')?.on?.click).toEqual([{ do: 'next' }]);
    expect(warnings.filter((w) => /Zoom/.test(w.message))).toEqual([]);
    expect(validateProject(r.project).ok).toBe(true);
  });

  it('Zoom SEM "Voltar ao Zoom": o goto de sempre e nada muda no fim da seção', async () => {
    const { S, obj } = await importZoom('0');
    expect(obj(1, 'Zoom de Seção 50')?.on?.click).toEqual([{ do: 'goto', slide: S(4).id }]);
    expect(S(6).advance.tapAnywhere).toBeUndefined();
  });

  it('putReturn: com "Após" (avanço automático) avisa o que fica; no quiosque sem botão não cabe', () => {
    const auto: Slide = {
      id: 'c1.s1',
      hidden: false,
      background: { type: 'none' },
      objects: [],
      advance: { onClick: false, afterMs: 2000 },
    };
    expect(putReturn(structuredClone(auto), false)).toEqual({ ok: false, why: 'ele avança sozinho ("Após")' });
    const tap: Slide = { ...structuredClone(auto), advance: { onClick: false, tapAnywhere: true, afterMs: 2000 } };
    expect(putReturn(tap, false)).toEqual({
      ok: true,
      why: 'o avanço automático ("Após") segue para o slide seguinte',
    });
    expect(tap.advance.tapActions).toEqual([{ do: 'return' }]);
    const kiosk: Slide = { ...structuredClone(auto), advance: { onClick: true } };
    expect(putReturn(kiosk, true).ok).toBe(false);
  });
});

describe('W19 PPTX-10 — link para Apresentação Personalizada', () => {
  it('em sequência ("Créditos" = 7, 8, com volta): call no 1º e a volta no último; fora de sequência ("Galeria" = 6, 2): goto no 1º + aviso específico', async () => {
    const { S, obj, warnings } = await importZoom();
    // sem o conserto: { do: 'unsupported' } ("Disponível numa próxima versão") + action.external ("arquivo ou programa")
    expect(obj(1, 'Créditos')?.on?.click).toEqual([{ do: 'call', slide: S(7).id }]);
    expect(obj(8, 'Seguir')?.on?.click).toEqual([{ do: 'return' }]);
    expect(obj(1, 'Galeria')?.on?.click).toEqual([{ do: 'goto', slide: S(6).id }]);
    expect(warnings.some((w) => w.code === 'action.external')).toBe(false);
    const w = warnings.find((x) => /apresentação personalizada «Galeria»/.test(x.message));
    // W19 (fechamento; pedido 2 do grupo pipeline): o código próprio (antes o contorno `project.integrity`)
    expect(w).toMatchObject({ code: 'action.approx', severity: 'warn' });
    expect(w?.message).toContain(
      'o link vai ao 1º slide dela (6); a ordem própria e a volta a este slide não são reproduzidas',
    );
  });
});

// --- PPTX-06: o relatório dos espaços reservados ---------------------------------------------------------------
const LAYOUT = `<p:sldLayout ${XMLNS} type="obj"><p:cSld name="Cena com Imagem"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
  <p:sp><p:nvSpPr><p:cNvPr id="2" name="Título 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(20, 20, 600, 60)}</p:spPr></p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="3" name="Conteúdo 2"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(20, 100, 600, 300)}<a:solidFill><a:srgbClr val="FFF2CC"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="4" name="Moldura da cena"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0, 0, 960, 540)}${rect}</p:spPr></p:sp>
</p:spTree></p:cSld></p:sldLayout>`;
const MASTER = `<p:sldMaster ${XMLNS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
  <p:sp><p:nvSpPr><p:cNvPr id="7" name="Faixa do tema"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0, 530, 960, 10)}${rect}</p:spPr></p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="8" name="Logo da ilha"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(900, 8, 48, 48)}${rect}</p:spPr></p:sp>
</p:spTree></p:cSld><p:txStyles/></p:sldMaster>`;
const ph = (id: number, name: string, phXml: string, spPr = ''): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr>${phXml}</p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${name}</a:t></a:r></a:p></p:txBody></p:sp>`;

describe('W19 PPTX-06 — relatório dos espaços reservados e das formas do Slide Mestre/layout', () => {
  it('espaço reservado importado certo não avisa; a aparência que o layout dá e não veio avisa; as formas do mestre e do layout avisam com nome', async () => {
    const { slide, warnings } = await slideOf(
      ph(2, 'Título 1', '<p:ph type="title"/>') +
        ph(3, 'Conteúdo 2', '<p:ph idx="1"/>') +
        // este redefine o preenchimento e o contorno: não perde nada
        ph(4, 'Conteúdo 3', '<p:ph idx="1"/>', '<a:noFill/><a:ln><a:noFill/></a:ln>'),
      '',
      { layoutXml: LAYOUT, masterXml: MASTER },
    );
    expect(slide.objects.find((o) => o.name === 'Título 1')).toMatchObject({ x: 20, y: 20, w: 600, h: 60 });
    const msgs = warnings.filter((w) => w.code === 'slide.placeholder').map((w) => w.message);
    // sem o conserto: um "espaço reservado … (herança parcial)" por espaço reservado + "N forma(s) de ppt/… (sem camada de layout)"
    expect([...msgs].sort()).toEqual(
      [
        'layout «Cena com Imagem»: 1 forma («Moldura da cena») não aparece nos slides com este layout — o VNbobo ainda não importa as formas do Slide Mestre e dos layouts (copie-as para os slides que precisam delas)',
        'Slide Mestre: 2 formas («Faixa do tema» e «Logo da ilha») não aparecem em nenhum slide — o VNbobo ainda não importa as formas do Slide Mestre e dos layouts (copie-as para os slides que precisam delas)',
        'espaço reservado "Conteúdo 2": o preenchimento e o contorno que o layout/Slide Mestre dão a ele não foram importados (no jogo ele aparece sem isso)',
      ].sort(),
    );
    expect(JSON.stringify(msgs)).not.toContain('ppt/');
  });
});
