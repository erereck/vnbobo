/**
 * Depois da F8 (PE49, trilha PACKER) — pacotes por CAPÍTULO na ordem de uso: a imagem usada por um capítulo só vai para
 * os pacotes dele; a usada por vários, para os pacotes do conjunto exato de capítulos (ou solta, se sozinha no grupo);
 * a reusada longe dentro do capítulo, para os pacotes de reuso (PE47: o slide frio pede poucos pacotes). "Baixar
 * capítulo" (o plano por asset do player → `builtFileFetchPath`) pede só pacotes com imagens daquele capítulo. Repros
 * SINTÉTICOS do S0 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção do itch.io (PE47–PE50)"): nada real.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mediaPackIssues, mediaPacksForSections } from '@vnbobo/format';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { PACK_TARGET_BYTES } from '../src/config.ts';
import { planMediaPacksData } from '../src/packages.ts';
import { listSiteFiles } from '../src/site.ts';
import { cleanTemps, recordMeasure, tempDir } from './helpers.ts';
import {
  aid,
  chapterDownload,
  makeSynthSite,
  packSite,
  slidePacks,
  type SynthSlide,
  type SynthSiteSpec,
} from './pe49-site.ts';

vi.setConfig({ testTimeout: 180_000 });
afterAll(cleanTemps);

const fileSha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex');

/**
 * O repro do S0 (PE49): 3 capítulos × 2 seções × 20 slides; cada slide = 1 imagem própria (40 KB) + 1 de um conjunto
 * de 30 compartilhadas (usadas por todos os capítulos); uma fala com a pose da Ana por seção.
 */
function s0Spec(): SynthSiteSpec {
  const images: Record<string, number> = {};
  const shared = [...Array(30).keys()].map((i) => aid(0x5000 + i));
  for (const a of shared) images[a] = 40_000;
  images[aid(0x9000)] = 30_000;
  images[aid(0x9001)] = 30_000;
  let n = 0;
  const chapters = ['cap1', 'cap2', 'cap3'].map((cap) => ({
    id: cap,
    sections: ['a', 'b'].map((sec) => ({
      id: sec,
      slides: [...Array(20).keys()].map((s): SynthSlide => {
        const own = aid(0x1000 + n++);
        images[own] = 40_000;
        const sh = shared[(s * 7 + cap.length + sec.charCodeAt(0)) % shared.length] as string;
        return {
          id: `${cap}.${sec}${s}`,
          images: [own, sh],
          ...(s === 3 ? { line: { speaker: 'ana', expression: 'feliz' } } : {}),
        };
      }),
    })),
  }));
  return {
    images,
    chapters,
    characters: [
      { id: 'ana', name: 'Ana', color: '#D2486C', icon: aid(0x9000), sprites: { feliz: aid(0x9001) }, side: 'left' },
    ],
  };
}

describe('PE49 — pacotes por capítulo na ordem de uso', () => {
  it('o repro do S0: Baixar capítulo ≤ +3 % dos bytes soltos, 0 pacote com imagem de outro capítulo; slide frio ≤ 2 pacotes; 2 rodadas = mesmos bytes', async () => {
    const site = makeSynthSite(s0Spec());
    const out = tempDir();
    const a = await packSite('itch-zip', site.dir, join(out, 'a.zip'), 'always');
    const b = await packSite('itch-zip', site.dir, join(out, 'b.zip'), 'always');
    expect(fileSha(a.res.output?.file as string)).toBe(fileSha(b.res.output?.file as string));
    expect(mediaPackIssues(a.packed)).toEqual([]);
    const measures: Record<string, unknown> = {};
    for (const cap of ['cap1', 'cap2', 'cap3']) {
      const d = chapterDownload(site, a.packed, cap);
      measures[cap] = d;
      expect(d.overheadPct, cap).toBeLessThanOrEqual(3);
      expect(d.foreignPacks, cap).toBe(0);
      // o índice: os pacotes das seções do capítulo cobrem tudo o que o download pede
      const bySections = new Set(mediaPacksForSections(a.packed, [`${cap}/a`, `${cap}/b`]));
      expect(d.packs).toBeLessThanOrEqual(bySections.size);
    }
    // todo pacote com índice; os de um capítulo só citam seções dele
    for (const [p, info] of Object.entries(a.packed.packs ?? {})) {
      expect(info.sections?.length, p).toBeGreaterThan(0);
      expect(info.bytes).toBeLessThanOrEqual(PACK_TARGET_BYTES);
    }
    // o slide frio de cap3 (própria + compartilhada): ≤ 2 pacotes
    const cold = slidePacks(site, a.packed, 'cap3.b5');
    expect(cold.size).toBeLessThanOrEqual(2);
    // a pose da fala foi junto (PE48)
    expect(a.packed.images[aid(0x9001)]?.pack).toBeDefined();
    const data = planMediaPacksData(a.plan);
    recordMeasure('pe49-s0-repro', {
      packs: Object.keys(a.packed.packs ?? {}).length,
      zipFiles: a.res.output?.files,
      loose: data?.loose,
      download: measures,
      coldSlidePacks: cold.size,
    });
  });

  it('o repro do PE47 (8 imagens reusadas de 8 slides num slide frio): ≤ 2 pacotes', async () => {
    const images: Record<string, number> = {};
    const cold = [0, 4, 8, 12, 16, 20, 24, 28];
    const slides: SynthSlide[] = [];
    for (let i = 0; i < 36; i++) images[aid(i)] = 110_000;
    for (let k = 0; k < 40; k++) {
      const id = `cap1.s${k}`;
      slides.push({ id, images: k === 36 ? cold.map((i) => aid(i)) : k < 36 ? [aid(k)] : [] });
    }
    const site = makeSynthSite({ images, chapters: [{ id: 'cap1', sections: [{ id: 'main', slides }] }] });
    const r = await packSite('itch-zip', site.dir, join(tempDir(), 'pe47.zip'), 'always');
    expect(mediaPackIssues(r.packed)).toEqual([]);
    const packs = slidePacks(site, r.packed, 'cap1.s36');
    const bytes = [...packs].reduce((s, p) => s + (r.packed.packs?.[p]?.bytes ?? 0), 0);
    recordMeasure('pe49-pe47-cold', { packs: Object.keys(r.packed.packs ?? {}).length, coldPacks: packs.size, bytes });
    expect(packs.size).toBeLessThanOrEqual(2);
    // o slide de cada imagem continua pedindo 1 pacote (o da imagem: o comum ou o de reuso)
    for (let k = 0; k < 36; k++) expect(slidePacks(site, r.packed, `cap1.s${k}`).size).toBeLessThanOrEqual(1);
  });

  it('o sintético de 1.060 imagens (plantão PE43–46): ≤ 1.000 arquivos, mesmos arquivos e pacotes do PE43', async () => {
    const images: Record<string, number> = {};
    const chapters: SynthSiteSpec['chapters'][number][] = [];
    for (let i = 0; i < 1060; i++) images[aid(i)] = 27_000 + (i % 13) * 100;
    images[aid(5000)] = 1_400_000; // o fundo grande (solto)
    for (const [c, cap] of ['cap1', 'cap2'].entries())
      chapters.push({
        id: cap,
        sections: [
          {
            id: 'main',
            slides: [...Array(53).keys()].map((s) => {
              const g = c * 53 + s;
              const own = [...Array(10).keys()].map((k) => aid(g * 10 + k));
              return { id: `${cap}.s${s + 1}`, images: cap === 'cap2' && s === 19 ? [...own, aid(5000)] : own };
            }),
          },
        ],
      });
    const site = makeSynthSite({ images, chapters });
    const before = listSiteFiles(site.dir).length;
    const r = await packSite('itch-zip', site.dir, join(tempDir(), 'big.zip'));
    const files = r.res.output?.files as number;
    const packs = Object.keys(r.packed.packs ?? {}).length;
    recordMeasure('pe49-1060', { siteFiles: before, zipFiles: files, packs });
    expect(before).toBeGreaterThan(1000);
    expect(files).toBeLessThanOrEqual(1000);
    // PE43 (ed26260, ESTE site medido com o agrupamento de antes, 31/10): 106 pacotes, 115 arquivos no zip (+ o
    // retained.json do PE50 = 116). Aumento ≤ 5 % (medido depois: 106 e 116 — nenhuma imagem é de dois capítulos).
    expect(packs).toBeLessThanOrEqual(Math.floor(106 * 1.05));
    expect(files).toBeLessThanOrEqual(Math.floor(116 * 1.05));
    expect(mediaPackIssues(r.packed)).toEqual([]);
  });

  it('acima do limite com imagens de vários capítulos soltas: os grupos voltam ao 1º capítulo até caber (dito no resumo)', async () => {
    // 4 capítulos; 11 imagens, cada uma usada por um conjunto DIFERENTE de capítulos (grupos de 1 arquivo = soltas) +
    // 40 próprias por capítulo; arquivos extras para a lista ficar entre 1.000 e 1.011 sem a volta ao 1º capítulo
    const caps = ['cap1', 'cap2', 'cap3', 'cap4'];
    const combos: string[][] = [];
    for (let m = 0; m < 16; m++) {
      const set = caps.filter((_, i) => m & (1 << i));
      if (set.length > 1) combos.push(set);
    }
    const images: Record<string, number> = {};
    combos.forEach((_, i) => (images[aid(0x7000 + i)] = 5_000));
    const chapters = caps.map((cap, ci) => ({
      id: cap,
      sections: [
        {
          id: 'main',
          slides: [...Array(40).keys()].map((s): SynthSlide => {
            const own = aid(0x100 * (ci + 1) + s);
            images[own] = 5_000;
            const sharedHere = combos.flatMap((set, i) => (set.includes(cap) && i % 40 === s ? [aid(0x7000 + i)] : []));
            return { id: `${cap}.s${s}`, images: [own, ...sharedHere] };
          }),
        },
      ],
    }));
    const probe = makeSynthSite({ images, chapters });
    const base = listSiteFiles(probe.dir).length;
    // com pacotes, sem a volta: (base + 1 retained + 1 LICENSES? não) − 171 imagens + pacotes + 11 soltas; o extra
    // completa até passar de 1.000 só por causa das 11 soltas
    const r0 = await packSite('itch-zip', probe.dir, join(tempDir(), 'p.zip'), 'always');
    const free = 1000 - (r0.res.output?.files as number);
    const extra: Record<string, string> = {};
    for (let i = 0; i < free + 5; i++) extra[`game/data/x${i}.json`] = '{}';
    const site = makeSynthSite({ images, chapters, extra });
    const r = await packSite('itch-zip', site.dir, join(tempDir(), 'q.zip'));
    const data = planMediaPacksData(r.plan);
    recordMeasure('pe49-demote', { base, free, files: r.res.output?.files, demoted: data?.demoted });
    expect(r.res.output?.files).toBeLessThanOrEqual(1000);
    expect(data?.demoted?.files).toBeGreaterThanOrEqual(5);
    expect(data?.demoted?.files).toBeLessThanOrEqual(11);
    expect(mediaPackIssues(r.packed)).toEqual([]);
    const logs = r.ctx.events.filter((e) => e.type === 'log').map((e) => (e as { message: string }).message);
    expect(logs.some((m) => /imagem\(ns\) de vários capítulos foram para o pacote do 1º capítulo/.test(m))).toBe(true);
    // sem a pressão do limite (o probe): as 11 ficam soltas como "compartilhada"
    expect(planMediaPacksData(r0.plan)?.loose).toContainEqual({ reason: 'compartilhada', files: 11, bytes: 55_000 });
  });
});
