/**
 * Critérios (a) e (b) do D1 com os 3 sites REAIS (CÓPIA de `local/dist/<jogo>` — o original nunca é tocado; skipIf
 * sem o site ou sem Git): push num repositório nu pelo `git http-backend` de verdade + o GitHub FALSO; `git fsck`
 * limpo; `git ls-tree -r` = o site menos os excluídos, com os mesmos hashes; pack e tempos medidos; 2º envio depois de
 * trocar 1 pedaço e o `build.json`. As medidas saem no console (linha `MEDIDA`).
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { driverFor } from '../src/driver.ts';
import { listSiteFiles } from '../src/site.ts';
import {
  CANARY_TOKEN,
  fakeGitHub,
  fakeGitRemote,
  fakeLiveSite,
  hasGit,
  parseCommit,
  testDeployContext,
} from '../testing/index.ts';
import { cleanTemps, copyRealSite, githubTarget, hasRealSite, ms, recordMeasure } from './helpers.ts';

const gh = driverFor('github-pages');
const MIB = 1024 * 1024;

afterAll(cleanTemps);

const SITES = ['subteste', 'jantar', 'salve'] as const;

describe.each(SITES)('GitHub Pages com o site real (%s)', (name) => {
  it.skipIf(!hasGit() || !hasRealSite(name))(
    'push no repositório nu (git http-backend): fsck limpo, árvore = site − excluídos, 2º envio pequeno',
    async () => {
      const original = statSync(
        join(import.meta.dirname, '..', '..', '..', 'local', 'dist', name, 'game', 'build.json'),
      );
      const site = copyRealSite(name) as string;
      const git = await fakeGitRemote({ backend: 'git-http-backend' });
      const api = await fakeGitHub({ git });
      const live = await fakeLiveSite({ from: git });
      try {
        const ctx = testDeployContext({ github: api, git });
        const target = githubTarget(git.owner, git.repo, `${live.url}/`);
        const input = { target, projectId: name, siteDir: site, hideFromSearch: true };
        const all = listSiteFiles(site);

        await gh.connect?.({ token: CANARY_TOKEN, owner: git.owner, repo: git.repo }, ctx);
        let t0 = performance.now();
        const plan1 = await gh.plan(input, ctx);
        const planMs = ms(t0);
        t0 = performance.now();
        const res1 = await gh.commit(plan1, input, ctx, () => undefined);
        const commitMs = ms(t0);
        const push1 = git.pushes.at(-1);
        const rest1 = api.restCalls;
        const polls1 = api.pagesPolls;

        expect(res1.live).toBe(true);
        expect(api.blobCreates).toBe(0);
        expect(rest1).toBeLessThanOrEqual(6);
        expect(polls1).toBeLessThanOrEqual(60);
        const excluded = plan1.excluded.map((e) => e.path).sort();
        expect(excluded).toEqual(['.github/workflows/deploy.yml', 'PUBLICAR.md', 'vercel.json']);
        expect(plan1.finalFiles.length).toBe(all.length - 3);
        if (name === 'subteste') {
          // censo do D1: 962 → 959; o build da F5 (W9, 18/10) passou a gravar a capa `game/cover.<hash8>.jpg` (+1)
          const cover = all.filter((f) => /^game\/cover\.[0-9a-f]{8}\.jpg$/.test(f.path)).length;
          // o B1 (marco 1, 18/10) grava SEMPRE `game/retained.json` (vai ao GitHub: +1) — pedido 4 do B1, W14
          const retained = all.filter((f) => f.path === 'game/retained.json').length;
          expect(all.length).toBe(962 + cover + retained);
          expect(plan1.finalFiles.length).toBe(959 + cover + retained);
          expect(push1?.packBytes ?? Infinity).toBeLessThanOrEqual(125 * MIB);
        }
        const head1 = (await git.head()) as string;
        const fsck1 = await git.fsck();
        expect(fsck1.ok, fsck1.output).toBe(true);
        const tree = await git.listTree(head1);
        const blobs = new Map(tree.entries.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
        expect(blobs.size).toBe(plan1.finalFiles.length);
        for (const f of plan1.finalFiles) expect(blobs.get(f.path), f.path).toBe(f.hash);
        expect(plan1.summary.bytesOnWire).toBeGreaterThanOrEqual(push1?.packBytes ?? 0);

        // 2º envio: 1 pedaço e o build.json mudam
        api.resetCounters();
        const published = readFileSync(join(site, 'game', 'build.json'));
        const bj = JSON.parse(published.toString('utf8')) as { sections: Record<string, string[]>; builtAt: string };
        const chunk = Object.values(bj.sections)[0]?.[0] as string;
        const chunkPath = join(site, 'game', ...chunk.split('/'));
        const chunkJson = JSON.parse(readFileSync(chunkPath, 'utf8')) as Record<string, unknown>;
        writeFileSync(chunkPath, JSON.stringify({ ...chunkJson, editadoNoTeste: true }));
        writeFileSync(join(site, 'game', 'build.json'), JSON.stringify({ ...bj, builtAt: '2026-10-17T23:59:00.000Z' }));
        t0 = performance.now();
        const plan2 = await gh.plan({ ...input, publishedBuildJson: published }, ctx);
        const plan2Ms = ms(t0);
        t0 = performance.now();
        const res2 = await gh.commit(plan2, { ...input, publishedBuildJson: published }, ctx, () => undefined);
        const commit2Ms = ms(t0);
        const push2 = git.pushes.at(-1);
        expect(res2.live).toBe(true);
        expect(api.restCalls).toBeLessThanOrEqual(4);
        expect(api.blobCreates).toBe(0);
        expect(plan2.summary.files).toMatchObject({ new: 0, changed: 2, removed: 0 });
        expect(push2?.packBytes ?? Infinity).toBeLessThanOrEqual(200 * 1024);
        const depth = chunk.split('/').length; // chapters/<cap>/<arquivo> → árvores: raiz, game, chapters, <cap>
        expect(push2?.byType).toEqual({ blob: 2, tree: depth + 1, commit: 1 });
        const head2 = (await git.head()) as string;
        expect(parseCommit((await git.readObject(head2))?.data ?? Buffer.alloc(0)).parents).toEqual([]);
        expect(await git.commitCount()).toBe(1);
        const fsck2 = await git.fsck();
        expect(fsck2.ok, fsck2.output).toBe(true);
        expect(plan2.summary.bytesOnWire).toBeGreaterThanOrEqual(push2?.packBytes ?? 0);

        // o original não foi tocado
        const after = statSync(
          join(import.meta.dirname, '..', '..', '..', 'local', 'dist', name, 'game', 'build.json'),
        );
        expect(after.mtimeMs).toBe(original.mtimeMs);

        recordMeasure('github', {
          site: name,
          files: all.length,
          sent: plan1.finalFiles.length,
          siteBytes: plan1.summary.bytesTotal,
          push1: { packBytes: push1?.packBytes, objects: push1?.objects, byType: push1?.byType },
          estimate1: plan1.summary.bytesOnWire,
          rest1,
          polls1,
          planMs,
          commitMs,
          push2: { packBytes: push2?.packBytes, byType: push2?.byType },
          estimate2: plan2.summary.bytesOnWire,
          rest2: api.restCalls,
          plan2Ms,
          commit2Ms,
        });
      } finally {
        await Promise.all([git.close(), api.close(), live.close()]);
      }
    },
    600_000,
  );
});
