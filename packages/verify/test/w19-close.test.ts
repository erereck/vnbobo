/**
 * W19 — fechamento (arquiteto de plantão): o pedido 1 do grupo pipeline — `asset.unsupportedFormat`, o objeto ou a ação
 * que cita um asset que EXISTE mas que o navegador não mostra/toca (EMF, WMV, MIDI… — `kind: 'other'`). Antes o aviso
 * era da INTEGRIDADE (o painel mostrava em "Outros avisos do projeto", com um título genérico); agora é do verificador,
 * no objeto, onde ele está gravado (slide cru e layout). Projetos SINTÉTICOS.
 */
import { checkProjectIntegrity, type AssetEntry, type LayoutDef, type SceneObject } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { VERIFY_CODES, verifyProject, type VerifyIssue } from '../src/index.ts';
import { ASSET, build, button, go, slide, type Built } from './build.ts';

const EMF = 'e0e0e0e0e0e0e0e0';
const WMV = 'a5a5a5a5a5a5a5a5';
const MID = 'd1d1d1d1d1d1d1d1';

const other = (mime: string, name: string): AssetEntry => ({
  kind: 'other',
  mime,
  file: `assets/x.${name.split('.').pop()}`,
  bytes: 10,
  originalName: name,
  origin: [],
});

const box = { x: 0, y: 0, w: 10, h: 10 };

function project(objects: SceneObject[]): Built {
  const b = build([
    {
      id: 'a',
      slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }), slide('a.s2', { objects })],
    },
  ]);
  b.project.assets[EMF] = other('image/emf', 'farol.emf');
  b.project.assets[WMV] = other('video/x-ms-asf', 'antigo.wmv');
  b.project.assets[MID] = other('audio/midi', 'tema.mid');
  return b;
}

const only = (b: Built): VerifyIssue[] =>
  verifyProject(b.project, b.sections).issues.filter((i) => i.code === 'asset.unsupportedFormat');

describe('W19 fechamento — asset.unsupportedFormat (o navegador não mostra/toca)', () => {
  it('é aviso do catálogo', () => {
    expect(VERIFY_CODES['asset.unsupportedFormat'].severity).toBe('warn');
  });

  it('imagem EMF, vídeo WMV (com pôster), "Tocar som" MIDI e "Trocar imagem" EMF: um aviso no objeto/ação; a integridade não repete', () => {
    const b = project([
      { id: 'a.s2/90', name: 'Clip-art', kind: 'image', ...box, image: { asset: EMF } },
      {
        id: 'a.s2/91',
        name: 'filme antigo',
        kind: 'media',
        ...box,
        media: { asset: WMV, type: 'video' },
        poster: { asset: ASSET },
      },
      button('a.s2/92', [
        { do: 'sound', asset: MID },
        { do: 'setImage', target: 'a.s2/90', asset: EMF },
      ]),
      // controle: imagem PNG não avisa
      { id: 'a.s2/93', name: 'Foto', kind: 'image', ...box, image: { asset: ASSET } },
    ]);
    const issues = only(b);
    expect(issues.map((i) => [i.slideId, i.objectId, i.severity]).sort()).toEqual(
      [
        ['a.s2', 'a.s2/90', 'warn'],
        ['a.s2', 'a.s2/91', 'warn'],
        ['a.s2', 'a.s2/92', 'warn'],
        ['a.s2', 'a.s2/92', 'warn'],
      ].sort(),
    );
    const text = issues.map((i) => i.message).join('\n');
    expect(text).toContain('imagem «Clip-art» (arquivo "farol.emf", image/emf) num formato que o navegador não mostra');
    expect(text).toContain('vídeo «filme antigo» (arquivo "antigo.wmv", video/x-ms-asf)');
    expect(text).toContain('aparece só a imagem parada');
    expect(text).toContain('som "tema.mid" (audio/midi) num formato que o navegador não toca');
    expect(text).toContain('imagem "farol.emf" (image/emf) num formato que o navegador não mostra');
    // sem o conserto do fechamento: a integridade avisava os 4 (o painel em "Outros avisos do projeto")
    expect(
      checkProjectIntegrity(b.project, b.sections).filter((i) => /navegador não (?:mostra|toca)/.test(i.message)),
    ).toEqual([]);
  });

  it('no layout de jogo: o aviso aponta o layout (caminho), sem slide', () => {
    const b = project([]);
    const layout: LayoutDef = {
      id: 'fala',
      name: 'Fala',
      objects: [{ id: 'fala/5', name: 'Moldura', kind: 'image', ...box, image: { asset: EMF } }],
    };
    b.project.layouts = [layout];
    const issues = only(b);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ objectId: 'fala/5', path: 'project.json#$.layouts[0]' });
    expect(issues[0]?.slideId).toBeUndefined();
  });

  it('projeto sem asset `other`: nenhum aviso (os 3 jogos não têm nenhum — W19)', () => {
    expect(only(project([{ id: 'a.s2/93', name: 'Foto', kind: 'image', ...box, image: { asset: ASSET } }]))).toEqual(
      [],
    );
  });
});
