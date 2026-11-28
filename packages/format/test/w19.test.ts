/**
 * W19 (3ª caça a bugs pelo uso real — conserto do grupo pipeline, 24/10/2026). Dados SINTÉTICOS (fixture `minimal`).
 *
 * - PPTX-03/12: objeto que cita um asset que existe mas que o NAVEGADOR não mostra/toca (EMF, WMV, MIDI… — `kind:
 *   'other'`): o Verificar Jogo não dizia nada e o site publicado ficava com imagem quebrada / vídeo parado. Agora o
 *   VERIFICADOR avisa no objeto (`asset.unsupportedFormat`, fechamento da W19 — antes, a integridade), com as frases
 *   de `webFormatIssue`/`webActionIssue`.
 * - PPTX-09/13: `MacroRule.projects`/`ShapeRule.projects` (regra de UM jogo num perfil compartilhado) — o validador do
 *   perfil aceita (lista não vazia de IDs).
 */
import { describe, expect, it } from 'vitest';
import {
  WEB_FORMAT_ISSUE_RE,
  assertValidProfile,
  checkProjectIntegrity,
  isWebAsset,
  validateProfile,
  webActionIssue,
  webFormatIssue,
  type AssetEntry,
  type MacroRuleProfile,
  type Project,
  type SceneObject,
  type SectionFile,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

const PNG = 'b0bddbff73a4d537';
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

function world(objects: SceneObject[]): { project: Project; sections: SectionFile[] } {
  const { project, section } = loadMinimal() as { project: Project; section: SectionFile };
  project.assets[EMF] = other('image/emf', 'farol.emf');
  project.assets[WMV] = other('video/x-ms-asf', 'antigo.wmv');
  project.assets[MID] = other('audio/midi', 'tema.mid');
  section.slides[1]?.objects.push(...objects);
  return { project, sections: [section] };
}

const box = { x: 0, y: 0, w: 10, h: 10 };

describe('W19 PPTX-03/12 — o Verificar avisa o objeto com arquivo que o navegador não mostra/toca', () => {
  it('imagem EMF, vídeo WMV, som MIDI e as ações "Tocar som"/"Trocar imagem": AVISO no objeto/ação', () => {
    const { project, sections } = world([
      { id: 'demo.s257/90', name: 'Clip-art', kind: 'image', ...box, image: { asset: EMF } },
      {
        id: 'demo.s257/91',
        name: 'filme antigo',
        kind: 'media',
        ...box,
        media: { asset: WMV, type: 'video' },
        poster: { asset: PNG },
      },
      {
        id: 'demo.s257/92',
        name: 'Botão',
        kind: 'shape',
        ...box,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        on: {
          click: [
            { do: 'sound', asset: MID },
            { do: 'setImage', target: 'demo.s257/90', asset: EMF },
            { do: 'sound', asset: PNG },
          ],
        },
      },
      // controles: os mesmos objetos com asset de navegador não avisam
      { id: 'demo.s257/93', name: 'Foto', kind: 'image', ...box, image: { asset: PNG } },
    ]);
    // W19 (fechamento; pedido 1 do grupo pipeline): o aviso é do VERIFICADOR (`asset.unsupportedFormat`, com título e
    // ajuda no painel — `verify/test/w19-close.test.ts`); a integridade não o emite mais. As frases são estas:
    expect(checkProjectIntegrity(project, sections).filter((i) => WEB_FORMAT_ISSUE_RE.test(i.message))).toEqual([]);
    const objects = sections[0]!.slides[1]!.objects;
    const issues = [
      ...objects.flatMap((o) => o.on?.click ?? []).map((a) => webActionIssue(a, project.assets)),
      ...objects.map((o) => webFormatIssue(o, project.assets)),
    ].filter((m): m is string => m !== null);
    expect(issues).toHaveLength(5);
    expect(issues.every((m) => WEB_FORMAT_ISSUE_RE.test(m))).toBe(true);
    const text = issues.join('\n');
    expect(text).toContain(
      'imagem «Clip-art» (arquivo "farol.emf", image/emf) num formato que o navegador não mostra: no site publicado o lugar fica vazio — troque por uma PNG',
    );
    expect(text).toContain(
      'vídeo «filme antigo» (arquivo "antigo.wmv", video/x-ms-asf) num formato que o navegador não toca: no site publicado aparece só a imagem parada — troque por um MP4',
    );
    expect(text).toContain('som "tema.mid" (audio/midi) num formato que o navegador não toca');
    expect(text).toContain('imagem "farol.emf" (image/emf) num formato que o navegador não mostra');
    // "Tocar som" com uma IMAGEM (PNG) também não toca
    expect(text).toContain('som "image1.png" (image/png) num formato que o navegador não toca');
  });

  it('isWebAsset: imagem = image; mídia = audio/video', () => {
    expect(isWebAsset({ kind: 'image' }, 'image')).toBe(true);
    expect(isWebAsset({ kind: 'other' }, 'image')).toBe(false);
    expect(isWebAsset({ kind: 'audio' }, 'media')).toBe(true);
    expect(isWebAsset({ kind: 'video' }, 'media')).toBe(true);
    expect(isWebAsset({ kind: 'other' }, 'media')).toBe(false);
    expect(isWebAsset({ kind: 'image' }, 'media')).toBe(false);
  });
});

describe('W19 PPTX-09/13 — regras de perfil por projeto', () => {
  const profile = (extra: object): unknown => ({
    format: 'novelo-profile/1',
    id: 'p',
    title: 'P',
    macros: [{ id: 'm', macro: 'Save', actions: [{ do: 'save' }], category: 'system', ...extra }],
    shapes: [{ id: 's', name: '^Label1$', remove: true, ...extra }],
  });

  it('`projects` (lista de IDs) é aceito em regra de macro e de shape', () => {
    const p: MacroRuleProfile = assertValidProfile(profile({ projects: ['jantar'] }));
    expect(p.macros[0]?.projects).toEqual(['jantar']);
    expect(p.shapes[0]?.projects).toEqual(['jantar']);
  });

  it('lista vazia ou com texto vazio é recusada', () => {
    expect(validateProfile(profile({ projects: [] })).ok).toBe(false);
    expect(validateProfile(profile({ projects: [''] })).ok).toBe(false);
  });
});
