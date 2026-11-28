/**
 * Depois da F8 (PE53, trilha OFFLINE) — a conta ÚNICA de imagens (`playAssetIds`, formato) no planejador dos pacotes:
 * o `MediaPackInfo.sections` passa a ter as seções das poses citadas só pela FALA, e todo arquivo agrupado que um slide
 * mostra (`playAssetIds(resolvido).shown`) está num pacote cujo `sections` tem a seção dele. Repros SINTÉTICOS: o do
 * S0 do plantão f8l (`pe53-site.ts`) e o do PE49 (3 capítulos × 2 seções, imagens compartilhadas, fala com pose).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createSlideResolver, mediaPackIssues, playAssetIds, type BuildManifest, type Slide } from '@vnbobo/format';
import { cleanTemps, tempDir } from './helpers.ts';
import { aid, makeSynthSite, packSite, type SynthSite } from './pe49-site.ts';
import { POSE, SHARED, makePe53Site } from './pe53-site.ts';

afterAll(cleanTemps);

/** O sintético do PE49 (o mesmo de `player/test/pe49-offline-plan.test.ts`). */
function pe49Site(): SynthSite {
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
      slides: [...Array(20).keys()].map((s) => {
        const own = aid(0x1000 + n++);
        images[own] = 40_000;
        const sh = shared[(s * 7 + cap.length + sec.charCodeAt(0)) % 30] as string;
        return {
          id: `${cap}.${sec}${s}`,
          images: [own, sh],
          ...(s === 3 ? { line: { speaker: 'ana', expression: 'feliz' } } : {}),
        };
      }),
    })),
  }));
  return makeSynthSite({
    images,
    chapters,
    characters: [
      { id: 'ana', name: 'Ana', color: '#D2486C', icon: aid(0x9000), sprites: { feliz: aid(0x9001) }, side: 'left' },
    ],
  });
}

/** Para cada slide: os arquivos agrupados que ele mostra e que estão num pacote SEM a seção dele no `sections`. */
function outsideSections(site: SynthSite, packed: BuildManifest): { checked: number; outside: string[] } {
  const byId = new Map<string, Slide>();
  for (const files of Object.values(site.manifest.sections))
    for (const f of files) {
      const j = JSON.parse(readFileSync(join(site.dir, 'game', f), 'utf8')) as { slides: Slide[] };
      for (const s of j.slides) byId.set(s.id, s);
    }
  const resolver = createSlideResolver((id) => byId.get(id));
  const outside: string[] = [];
  let checked = 0;
  for (const ch of site.project.chapters)
    for (const sec of ch.sections) {
      const key = `${ch.id}/${sec.id}`;
      for (const id of sec.slides) {
        const shown = playAssetIds(resolver.resolve(site.project, id), site.project).shown;
        for (const [k, b] of Object.entries(packed.images)) {
          if (!b.pack || !shown.has(k.slice(0, 16))) continue;
          checked++;
          if (!(packed.packs?.[b.pack.file]?.sections ?? []).includes(key)) outside.push(`${id} → ${k}`);
        }
      }
    }
  return { checked, outside };
}

describe('PE53 — a conta única no planejador dos pacotes', () => {
  it('repro do S0: a pose citada só pela fala do cap2 fica num pacote com sections ⊇ [cap1/a, cap2/a]', async () => {
    const site = makePe53Site();
    const { packed } = await packSite('itch-zip', site.dir, join(tempDir(), 'itch.zip'), 'always');
    const pose = packed.images[POSE];
    const shared = packed.images[SHARED];
    expect(pose?.pack, 'a pose num pacote').toBeTruthy();
    expect(shared?.pack?.file).toBe(pose?.pack?.file);
    const sections = packed.packs?.[pose?.pack?.file as string]?.sections ?? [];
    expect(sections).toEqual(expect.arrayContaining(['cap1/a', 'cap2/a']));
    expect(mediaPackIssues(packed)).toEqual([]);
    const r = outsideSections(site, packed);
    console.log(`[pe53-sections] s0: ${JSON.stringify({ sections, checked: r.checked, outside: r.outside.length })}`);
    expect(r.checked).toBeGreaterThan(80);
    expect(r.outside).toEqual([]);
  }, 120_000);

  it('sintético do PE49: 0 imagem mostrada fora do sections da seção do slide; mediaPackIssues = []', async () => {
    const site = pe49Site();
    const { packed } = await packSite('itch-zip', site.dir, join(tempDir(), 'itch.zip'), 'always');
    expect(mediaPackIssues(packed)).toEqual([]);
    const r = outsideSections(site, packed);
    console.log(`[pe53-sections] pe49: ${JSON.stringify({ checked: r.checked, outside: r.outside.length })}`);
    expect(r.checked).toBeGreaterThan(200);
    expect(r.outside).toEqual([]);
  }, 120_000);
});
