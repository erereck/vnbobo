// @vitest-environment node
/**
 * Depois da F8 (PE49, trilha PACKER) — a MEDIDA do "Baixar capítulo" com os pacotes por capítulo: o plano de verdade
 * do player (`offline.ts#planChapter`, sem mudança — por asset → `builtFileFetchPath`) sobre o pacote do itch.io
 * gerado pelo deploy, comparado com o mesmo plano no site SOLTO. Repro SINTÉTICO do S0 (3 capítulos × 2 seções,
 * imagens próprias + 30 compartilhadas por todos, uma fala com pose por seção; bytes de ruído — o plano não decodifica).
 * Critério: bytes de mídia ≤ +3 % dos soltos e nenhum pacote pedido traz imagem que o capítulo não usa.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { BuildManifest, Project } from '@vnbobo/format';
import { createBuildAssetResolver } from '../src/assets.ts';
import { planChapter, type OfflineContext } from '../src/offline.ts';

const GAME = 'http://127.0.0.1:1/game/';

afterAll(async () => (await import('../../deploy/test/helpers.ts')).cleanTemps());

async function s0Site() {
  const h = await import('../../deploy/test/pe49-site.ts');
  const { aid } = h;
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
  const site = h.makeSynthSite({
    images,
    chapters,
    characters: [
      { id: 'ana', name: 'Ana', color: '#D2486C', icon: aid(0x9000), sprites: { feliz: aid(0x9001) }, side: 'left' },
    ],
  });
  const { tempDir } = await import('../../deploy/test/helpers.ts');
  const r = await h.packSite('itch-zip', site.dir, join(tempDir(), 'itch.zip'), 'always');
  return { site, packed: r.packed };
}

/** O plano do player para um capítulo; `media` = só imagens e pacotes (o que muda com o agrupamento). */
async function plan(project: Project, manifest: BuildManifest, dir: string, chapter: string) {
  const ctx: OfflineContext = {
    project,
    manifest,
    gameBase: GAME,
    resolver: createBuildAssetResolver(manifest, GAME),
    env: {
      fetch: (async () => new Response('', { status: 200 })) as never,
      caches: null as never,
    },
  };
  const p = await planChapter(
    ctx,
    chapter,
    async (file) => JSON.parse(readFileSync(join(dir, 'game', ...file.split('/')), 'utf8')) as unknown,
    undefined,
    { probeSizes: false },
  );
  const media = p.files.filter((f) => f.url.startsWith(`${GAME}media/`));
  return { bytes: media.reduce((s, f) => s + f.bytes, 0), urls: media.map((f) => f.url.slice(GAME.length)) };
}

describe('PE49 — Baixar capítulo com pacotes por capítulo (o plano do player)', () => {
  it('cada capítulo: mídia ≤ +3 % dos bytes soltos; 0 pacote com imagem de outro capítulo', async () => {
    const { site, packed } = await s0Site();
    const out: Record<string, unknown> = {};
    for (const cap of ['cap1', 'cap2', 'cap3']) {
      const loose = await plan(site.project, site.manifest, site.dir, cap);
      const withPacks = await plan(site.project, packed, site.dir, cap);
      const looseFiles = new Set(loose.urls);
      const packs = withPacks.urls.filter((u) => u.startsWith('media/packs/'));
      let foreign = 0;
      for (const p of packs)
        if (Object.values(packed.images).some((b) => b.pack?.file === p && !looseFiles.has(b.file))) foreign++;
      const pct = +((withPacks.bytes / loose.bytes - 1) * 100).toFixed(2);
      out[cap] = {
        looseBytes: loose.bytes,
        packedBytes: withPacks.bytes,
        overheadPct: pct,
        packs: packs.length,
        foreign,
      };
      expect(packs.length, cap).toBeGreaterThan(0);
      expect(pct, cap).toBeLessThanOrEqual(3);
      expect(foreign, cap).toBe(0);
    }
    console.log(`[pe49-offline-plan] ${JSON.stringify(out)}`);
  }, 120_000);
});
