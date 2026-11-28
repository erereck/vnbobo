/**
 * W19 — correção final do grupo pipeline (24/10/2026). XML e binários SINTÉTICOS (nada dos jogos).
 *
 * - PPTX-09/13 (regressão do 1º conserto): as regras do JANTAR no perfil `generic` passaram a valer só com o ID de
 *   projeto `jantar`. Importado pelo EDITOR (o ID sai do nome do arquivo: ex. inventado "Jantar versão final.pptm" →
 *   `jantar-versao-final`), o JANTAR perdia a seta de fala como "tocar em qualquer lugar", o Salvar/Continuar/Novo
 *   jogo ("Disponível numa próxima versão") e o Label1. Agora o JANTAR é reconhecido pela MARCA do arquivo
 *   (`params.projectMarks.jantar`: o VBA com o hack de save do Slide215), com qualquer ID; e um jogo SEM a marca não
 *   ganha as regras nem com o ID `jantar`.
 * - PPTX-13: o rótulo ActiveX entrava sempre VAZIO e o relatório dizia "convertido". Agora a legenda vem da
 *   persistência do controle ([MS-OFORMS] §2.2.4 LabelControl, no CFB `contents`, no stream com o CLSID ou no XML);
 *   ilegível = rótulo vazio + aviso `control.unsupported` (nível aviso) dizendo que o texto ficou de fora.
 */
import { serializeDocument, validateProject, type ControlObject, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { bufferByteSource, importProject as importCore } from '../src/core.ts';
import { convertControls, NS, NODE_DIGEST, preloadSlideMedia } from '../src/index.ts';
import { loadBuiltinProfile } from '../src/profiles/index.ts';
import { formsControlStream, guidBytes, labelControlCaption, literalTemplate } from '../src/shapes/activex.ts';
import {
  activeXBinRels as binRels,
  jantarLikePptm,
  LABEL_CLSID,
  labelControl,
  labelStorage as storage,
  ocxXml,
} from './gen/jantar.ts';
import { pngImage, seededRng } from './gen/pptx.ts';
import { XMLNS, fakeSlideContext } from './support/context.ts';

describe('W19 PPTX-13 — a legenda do rótulo ActiveX ([MS-OFORMS] LabelControl)', () => {
  it('legenda comprimida (1 byte por caractere), em UTF-16 com o alinhamento dos campos, e sem legenda', () => {
    expect(labelControlCaption(labelControl('Pontos: 3'))).toBe('Pontos: 3');
    expect(labelControlCaption(labelControl('Olá'))).toBe('Olá');
    expect(labelControlCaption(labelControl('Placar ✓', { compressed: false, borders: true }))).toBe('Placar ✓');
    expect(labelControlCaption(labelControl(null))).toBe('');
  });

  it('o que não é um LabelControl legível dá undefined (versão, tamanho, legenda além do fim)', () => {
    const ok = labelControl('abc');
    expect(labelControlCaption(Uint8Array.from([0x02, 0x02, ...ok.subarray(2)]))).toBeUndefined();
    expect(labelControlCaption(ok.subarray(0, ok.length - 4))).toBeUndefined(); // cbLabel além do fim
    const long = Uint8Array.from(ok);
    long[16] = 0x40; // tamanho da legenda (comprimida) = 64 bytes, além do cbLabel
    expect(labelControlCaption(long)).toBeUndefined();
    expect(labelControlCaption(new Uint8Array(64).fill(2))).toBeUndefined(); // como o binário do .pptm do caçador
  });

  it('persistências: CFB "contents", stream com o CLSID na frente (ou sem), outras = undefined', () => {
    const stream = labelControl('Oi');
    expect(Array.from(guidBytes(LABEL_CLSID) ?? [])).toEqual([
      0x23, 0x9e, 0x8c, 0x97, 0xb0, 0xd4, 0xce, 0x11, 0xbf, 0x2d, 0x00, 0xaa, 0x00, 0x3f, 0x40, 0xd0,
    ]);
    expect(Array.from(formsControlStream(storage(stream), 'persistStorage', LABEL_CLSID) ?? [])).toEqual(
      Array.from(stream),
    );
    const prefixed = Uint8Array.from([...(guidBytes(LABEL_CLSID) ?? []), ...stream]);
    expect(Array.from(formsControlStream(prefixed, 'persistStreamInit', LABEL_CLSID) ?? [])).toEqual(
      Array.from(stream),
    );
    expect(Array.from(formsControlStream(stream, 'persistStream', LABEL_CLSID) ?? [])).toEqual(Array.from(stream));
    expect(formsControlStream(stream, 'persistStorage', LABEL_CLSID)).toBeUndefined(); // não é CFB
    expect(formsControlStream(stream, 'persistPropertyBag', LABEL_CLSID)).toBeUndefined();
    expect(literalTemplate('{pontos} de {{x}}')).toBe('{{pontos}} de {{{{x}}}}');
  });

  /** Um slide com UM rótulo ActiveX (posição pela imagem do Fallback) e a parte do controle dada. */
  async function labelSlide(ocx: string, bin?: Uint8Array) {
    const xml = `<p:sld ${XMLNS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>
      <p:controls><p:control name="Label1" r:id="rId5" imgW="100" imgH="20"><p:pic><p:nvPicPr><p:cNvPr id="7" name="Label1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="127000" y="254000"/><a:ext cx="1270000" cy="254000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:control></p:controls></p:cSld></p:sld>`;
    const sctx = await fakeSlideContext({
      xml,
      rels: [
        { id: 'rId2', type: 'image', target: 'ppt/media/image1.png' },
        { id: 'rId5', type: 'control', target: 'ppt/activeX/activeX1.xml' },
      ],
      parts: {
        'ppt/media/image1.png': pngImage(4, 4, seededRng(3)),
        'ppt/activeX/activeX1.xml': ocx,
        ...(bin
          ? { 'ppt/activeX/_rels/activeX1.xml.rels': binRels('activeX1.bin'), 'ppt/activeX/activeX1.bin': bin }
          : {}),
      },
    });
    await preloadSlideMedia(sctx);
    const [label] = (await convertControls(sctx)) as ControlObject[];
    return { label, warnings: sctx.file.ctx.warnings.list };
  }

  it('o rótulo entra COM o texto (CFB, CLSID + stream, XML); a fonte/cores do original ficam registradas como perda', async () => {
    const cases: [string, string, Uint8Array | undefined][] = [
      ['CFB (como o PowerPoint grava)', ocxXml('persistStorage'), storage(labelControl('Vidas: 3'))],
      [
        'CLSID + stream',
        ocxXml('persistStreamInit'),
        Uint8Array.from([...(guidBytes(LABEL_CLSID) ?? []), ...labelControl('Vidas: 3')]),
      ],
      ['XML', ocxXml('persistPropertyBag', `<ax:ocxPr ax:name="Caption" ax:value="Vidas: 3"/>`), undefined],
    ];
    for (const [what, ocx, bin] of cases) {
      const { label, warnings } = await labelSlide(ocx, bin);
      // sem o conserto: { type: 'label', text: '' } e lost ['label.caption']
      expect(label?.control, what).toEqual({ type: 'label', text: 'Vidas: 3' });
      expect(label?.origin?.lost, what).toEqual(['label.style']);
      expect(
        warnings.map((w) => w.code),
        what,
      ).toEqual(['control.activex']);
    }
    // chaves da legenda são texto, não variável
    const braces = await labelSlide(ocxXml('persistStorage'), storage(labelControl('{x}')));
    expect(braces.label?.control).toEqual({ type: 'label', text: '{{x}}' });
  });

  it('legenda ilegível (binário como o do .pptm do caçador, ou sem o .bin): rótulo vazio + AVISO dizendo que o texto ficou de fora', async () => {
    for (const [what, bin] of [
      ['binário sintético', new Uint8Array(64).fill(2)],
      ['sem o .bin', undefined],
    ] as const) {
      const { label, warnings } = await labelSlide(ocxXml('persistStreamInit'), bin);
      expect(label?.control, what).toEqual({ type: 'label', text: '' });
      expect(label?.origin?.lost, what).toEqual(['label.caption']);
      // sem o conserto: só 'control.activex' (nível info, "convertido")
      expect(
        warnings.map((w) => [w.code, w.severity]),
        what,
      ).toEqual([['control.unsupported', 'warn']]);
      expect(warnings[0]?.message, what).toBe(
        'rótulo ActiveX "Label1": o texto dele não foi importado (não deu para ler o controle) — o rótulo entra vazio; escreva o texto no editor',
      );
    }
  });
});

// --- PPTX-09/13: o JANTAR importado pelo editor (ID pelo nome do arquivo) ------------------------------------------
const NOW = (): Date => new Date('2026-10-24T00:00:00Z');

async function importJantarLike(projectId: string, vba = true) {
  const r = await importCore({
    projectId,
    title: 'Jantar sintético',
    profile: loadBuiltinProfile('generic'),
    sources: [
      {
        chapter: 'cap1',
        title: 'Parte 1',
        name: 'Jantar versão final.pptm',
        bytes: bufferByteSource(jantarLikePptm({ vba })),
      },
    ],
    digest: NODE_DIGEST,
    now: NOW,
  });
  const slides = new Map(r.sections.flatMap((s) => s.slides).map((s) => [s.origin?.index ?? 0, s] as const));
  const S = (i: number): Slide => slides.get(i) as Slide;
  const obj = (i: number, name: string) => S(i).objects.find((o) => o.name === name);
  const codes = r.report.warnings.map((w) => w.code);
  return { r, S, obj, codes };
}

describe('W19 PPTX-09/13 — o JANTAR é reconhecido pela marca do arquivo, não pelo ID do projeto', () => {
  it('importado com o ID do EDITOR (jantar-versao-final): seta de toque, Salvar/Continuar/Novo jogo e o Label1 fora — igual ao ID jantar', async () => {
    const editor = await importJantarLike('jantar-versao-final');
    const { S, obj, codes, r } = editor;
    // sem a correção final: advance { onClick: false } (só o triângulo avança no quiosque), as 3 macros viravam
    // "unsupported" (+ action.macroUnresolved) e o Label1 ficava (sem cleanup.removed)
    for (const i of [2, 3])
      expect(S(i).advance, `slide ${i}`).toMatchObject({ tapAnywhere: true, tapActions: [{ do: 'next' }] });
    expect(obj(1, 'Lixeira')?.on?.click).toEqual([{ do: 'save' }]);
    expect(obj(1, 'Continuar')?.on?.click).toEqual([{ do: 'load', slot: 'latest' }]);
    expect(obj(1, 'Novo jogo')?.on?.click).toEqual([{ do: 'goto', slide: S(3).id }]);
    expect(obj(1, 'Label1')).toBeUndefined();
    expect(codes).toContain('cleanup.removed');
    expect(codes).not.toContain('action.macroUnresolved');
    expect(validateProject(r.project).ok).toBe(true);
    // o resultado não depende do ID: as seções saem IGUAIS às do ID "jantar" (o da CLI)
    const cli = await importJantarLike('jantar');
    expect(cli.r.sections.map((s) => serializeDocument(s))).toEqual(r.sections.map((s) => serializeDocument(s)));
  });

  it('o mesmo arquivo SEM o VBA do JANTAR (outro jogo), mesmo com o ID "jantar": nada das regras do JANTAR; o Label1 fica com o texto', async () => {
    const { S, obj, codes, r } = await importJantarLike('jantar', false);
    // quiosque (como o JANTAR): sem a regra, só o triângulo avança
    expect(r.project.player.kiosk).toBe(true);
    for (const i of [2, 3]) expect(S(i).advance.tapAnywhere, `slide ${i}`).toBeUndefined();
    expect(obj(2, 'Triângulo isósceles 9')?.on?.click).toEqual([{ do: 'next' }]);
    expect(obj(1, 'Label1')).toMatchObject({ kind: 'control', control: { type: 'label', text: '761' } });
    expect(codes).not.toContain('cleanup.removed');
  });
});
