// @vitest-environment node
/**
 * W19 — fechamento (arquiteto de plantão): a frase e o grupo do painel Verificar Jogo para o código NOVO do verificador
 * pedido pelo grupo pipeline (pedido 1) — `asset.unsupportedFormat`, a imagem/o vídeo/o som num formato que o
 * navegador não mostra/toca (EMF, WMV, MIDI…). Antes o painel mostrava em "Outros avisos do projeto" ("Problema nos
 * dados do projeto: imagem «…» (arquivo "x.emf", image/emf)…"). Pelo verificador de verdade (`verifyProject` →
 * `findingsFrom` → `groupFindings`), sem jargão. E o relatório da importação: títulos de `action.approx` (pedido 2) e
 * de `control.unsupported` (pedido 10).
 */
import { describe, expect, it } from 'vitest';
import { checkProjectIntegrity, type AssetEntry } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { WARNING_TEXTS } from '../src/import/report.ts';
import { FINDING_TEXT, findingsFrom, groupFindings, type Finding } from '../src/verify/findings.ts';
import { ASSET, build, button, go, slide, type Built } from '../../verify/test/build.ts';

const JARGON = /DECISOES|runtime|`|\$\.|\bgoto\b|image\/|video\/|audio\/|x-ms-asf/;
const EMF = 'e0e0e0e0e0e0e0e0';
const WMV = 'a5a5a5a5a5a5a5a5';
const MID = 'd1d1d1d1d1d1d1d1';
const box = { x: 0, y: 0, w: 10, h: 10 };

const other = (mime: string, name: string): AssetEntry => ({
  kind: 'other',
  mime,
  file: `assets/x.${name.split('.').pop()}`,
  bytes: 10,
  originalName: name,
  origin: [],
});

function panel(b: Built): Finding[] {
  const r = verifyProject(b.project, b.sections, { scriptVars: { reads: [], writes: [] } });
  const integrity = checkProjectIntegrity(b.project, b.sections, { danglingSeverity: 'warning' });
  const ids = new Set(b.sections.flatMap((s) => s.slides.map((x) => x.id)));
  return findingsFrom(
    {
      issues: r.issues,
      integrity,
      chapters: [],
      slides: ids.size,
      missing: 0,
      ms: { build: 0, verify: 0, integrity: 0 },
    },
    (id) => ids.has(id),
    (id) => (ids.has(id) ? `Slide «${id}»` : undefined),
  );
}

function project(): Built {
  const b = build([
    {
      id: 'a',
      slides: [
        slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
        slide('a.s2', {
          objects: [
            { id: 'a.s2/90', name: 'Clip-art', kind: 'image', ...box, image: { asset: EMF } },
            {
              id: 'a.s2/91',
              name: 'filme antigo',
              kind: 'media',
              ...box,
              media: { asset: WMV, type: 'video' },
              poster: { asset: ASSET },
            },
            button('a.s2/92', [{ do: 'sound', asset: MID }]),
          ] as never,
        }),
      ],
    },
  ]);
  b.project.assets[EMF] = other('image/emf', 'farol.emf');
  b.project.assets[WMV] = other('video/x-ms-asf', 'antigo.wmv');
  b.project.assets[MID] = other('audio/midi', 'tema.mid');
  return b;
}

describe('W19 fechamento — painel Verificar: arquivo que o navegador não mostra/toca (asset.unsupportedFormat)', () => {
  it('um grupo próprio (título e ajuda), um item por objeto/ação, frases sem o tipo técnico; nada em "Outros avisos"', () => {
    const all = panel(project());
    const f = all.filter((x) => x.code === 'asset.unsupportedFormat');
    expect(f.map((x) => [x.slide, x.object, x.level]).sort()).toEqual(
      [
        ['a.s2', 'a.s2/90', 'warning'],
        ['a.s2', 'a.s2/91', 'warning'],
        ['a.s2', 'a.s2/92', 'warning'],
      ].sort(),
    );
    const text = f.map((x) => x.message);
    expect(text).toContain(
      'Imagem «Clip-art» (arquivo "farol.emf") num formato que o navegador não mostra: no site publicado o lugar fica vazio. Troque por uma PNG.',
    );
    expect(text).toContain(
      'Vídeo «filme antigo» (arquivo "antigo.wmv") num formato que o navegador não toca: no site publicado aparece só a imagem parada. Troque por um MP4.',
    );
    expect(text).toContain(
      'Som "tema.mid" num formato que o navegador não toca: no site publicado a ação fica sem som. Troque por um MP3.',
    );
    for (const m of text) expect(m).not.toMatch(JARGON);
    // sem o conserto: os 3 iam para "Outros avisos do projeto" (project.notice), com o tipo técnico
    expect(all.filter((x) => x.code === 'project.notice')).toEqual([]);
    const group = groupFindings(all).find((g) => g.code === 'asset.unsupportedFormat');
    expect(group).toMatchObject({
      level: 'warning',
      title: 'Imagens, sons ou vídeos que o navegador não mostra',
    });
    expect(FINDING_TEXT['asset.unsupportedFormat'].help).not.toMatch(JARGON);
  });

  it('relatório da importação: títulos de action.approx e control.unsupported (pedidos 2 e 10 do grupo pipeline)', () => {
    expect(WARNING_TEXTS['action.approx']).toBe('Link do PowerPoint convertido em parte: confira o caminho no jogo.');
    expect(WARNING_TEXTS['control.unsupported']).toBe('Controle do PowerPoint (ou o texto dele) que ficou de fora.');
  });
});
