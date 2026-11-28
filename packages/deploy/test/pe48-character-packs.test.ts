/**
 * Depois da F8 (PE48, trilha PACKER) — as poses de personagem (`characters[].icon`/`sprites`) que uma FALA mostra
 * entram nos pacotes do itch.io: o agrupamento conta o slide RESOLVIDO (`createSlideResolver` com o projeto), a mesma
 * conta do `prepare` do runtime. Fica solta, com o motivo, só a imagem que nenhum `prepare` cobre; o resumo diz quantas
 * e por quê. Repro SINTÉTICO do pedido (personagens `ana`/`beto`, o layout `fala` da fixture `vn`, bytes de ruído).
 */
import { mediaPackIssues } from '@vnbobo/format';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { listSiteFiles } from '../src/site.ts';
import { planMediaPacks } from '../src/media-packs.ts';
import { mediaPacksLooseLine, planMediaPacksData } from '../src/packages.ts';
import { cleanTemps, recordMeasure, tempDir } from './helpers.ts';
import { aid, makeSynthSite, packSite, type SynthSiteSpec } from './pe49-site.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanTemps);

const ICON = aid(1);
const FELIZ = aid(2);
const TRISTE = aid(3); // só em `characters` (nenhuma fala a usa)
const BETO = aid(4);
const THEME = aid(5);
const TABLE = aid(6);
const PARAM = aid(7);
const BIG = aid(8);
const SVG = aid(9);
const LAYOUT_DEFAULT = 'b0bddbff73a4d537'; // a imagem das vagas de retrato do layout `fala` (fixture `vn`)

function spec(): SynthSiteSpec {
  const own = [...Array(12).keys()].map((i) => aid(100 + i));
  return {
    images: {
      [ICON]: 30_000,
      [FELIZ]: 30_000,
      [TRISTE]: 30_000,
      [BETO]: 30_000,
      [THEME]: 10_000,
      [TABLE]: 10_000,
      [PARAM]: 10_000,
      [BIG]: 1024 * 1024 + 5,
      [SVG]: { bytes: 900, mime: 'image/svg+xml' },
      [LAYOUT_DEFAULT]: 500,
      ...Object.fromEntries(own.map((a) => [a, 20_000])),
    },
    characters: [
      { id: 'ana', name: 'Ana', color: '#D2486C', icon: ICON, sprites: { feliz: FELIZ, triste: TRISTE }, side: 'left' },
      { id: 'beto', name: 'Beto', color: '#2F6FDB', icon: BETO, side: 'right' },
    ],
    player: { theme: { title: { image: THEME } } },
    tables: { itens: { rows: [{ img: TABLE }] } },
    chapters: [
      {
        id: 'cap1',
        sections: [
          {
            id: 'a',
            slides: [
              { id: 'cap1.s1', images: [own[0] as string, BIG], line: { speaker: 'ana' } },
              { id: 'cap1.s2', images: [own[1] as string], line: { speaker: 'ana', expression: 'feliz' } },
              { id: 'cap1.s3', images: [own[2] as string, SVG], line: { speaker: 'beto' } },
              {
                id: 'cap1.s4',
                images: [own[3] as string],
                extra: { module: { id: 'demo', params: { picture: PARAM } } },
              },
              ...own.slice(4).map((a, k) => ({ id: `cap1.s${k + 5}`, images: [a] })),
            ],
          },
        ],
      },
    ],
  };
}

describe('PE48 — imagens de personagem nos pacotes; soltas com motivo', () => {
  it('icon e sprite citados por fala AGRUPADOS; a pose sem fala solta com fora-dos-slides; cada motivo contado', async () => {
    const site = makeSynthSite(spec());
    const sizes = new Map(listSiteFiles(site.dir).map((f) => [f.path, f.size]));
    const layout = await planMediaPacks(site.dir, site.manifest, sizes);
    const packedFiles = new Set(layout.packs.flatMap((p) => p.members.map((m) => m.slice('game/'.length))));
    const isPacked = (a: string): boolean => packedFiles.has(site.manifest.images[a]?.file as string);
    // as poses que as falas mostram (pelo slide RESOLVIDO): agrupadas
    expect(isPacked(ICON), 'icon da Ana (fala sem expressão)').toBe(true);
    expect(isPacked(FELIZ), 'sprite feliz (fala com expressão)').toBe(true);
    expect(isPacked(BETO), 'icon do Beto').toBe(true);
    // a pose que nenhuma fala usa: solta, "fora-dos-slides"
    expect(isPacked(TRISTE)).toBe(false);
    for (const a of [THEME, TABLE, PARAM, BIG, SVG]) expect(isPacked(a), a).toBe(false);
    const by = Object.fromEntries(layout.loose.map((l) => [l.reason, l.files]));
    expect(by).toEqual({ formato: 1, grande: 1, tema: 1, tabela: 1, parametro: 1, 'fora-dos-slides': 1 });
    const looseBytes = layout.loose.reduce((s, l) => s + l.bytes, 0);
    expect(looseBytes).toBe(900 + (1024 * 1024 + 5) + 10_000 * 3 + 30_000);
    // a linha do resumo
    const line = mediaPacksLooseLine({ loose: layout.loose });
    expect(line).toBe(
      'Imagens soltas: 6 (1,1 MB) — formato: 1, grande: 1, tema: 1, tabela: 1, parametro: 1, fora-dos-slides: 1.',
    );
    recordMeasure('pe48-character-packs', {
      packs: layout.packs.length,
      packedFiles: layout.files,
      loose: layout.loose,
    });
  });

  it('o pacote do itch: mediaPackIssues = [], índice por seção, o resumo lista as soltas; 2 rodadas = mesmos bytes', async () => {
    const site = makeSynthSite(spec());
    const out = tempDir();
    const a = await packSite('itch-zip', site.dir, join(out, 'a.zip'), 'always');
    const b = await packSite('itch-zip', site.dir, join(out, 'b.zip'), 'always');
    expect(Buffer.from(a.zip['game/build.json'] as Uint8Array).equals(b.zip['game/build.json'] as Uint8Array)).toBe(
      true,
    );
    expect(a.res.output?.bytes).toBe(b.res.output?.bytes);
    expect(mediaPackIssues(a.packed)).toEqual([]);
    expect(a.packed.images[ICON]?.pack).toBeDefined();
    expect(a.packed.images[FELIZ]?.pack).toBeDefined();
    expect(a.packed.images[TRISTE]?.pack).toBeUndefined();
    for (const info of Object.values(a.packed.packs ?? {})) expect(info.sections).toEqual(['cap1/a']);
    const data = planMediaPacksData(a.plan);
    expect(data?.loose?.map((l) => l.reason)).toEqual([
      'formato',
      'grande',
      'tema',
      'tabela',
      'parametro',
      'fora-dos-slides',
    ]);
    const logs = a.ctx.events.filter((e) => e.type === 'log').map((e) => (e as { message: string }).message);
    expect(logs.some((m) => /^Imagens soltas: 6 \(1,1 MB\) — formato: 1, grande: 1, tema: 1/.test(m))).toBe(true);
  });
});
