/**
 * R1 (F7) — SEM REGRESSÃO nos 3 jogos, no nível dos DADOS (critério (b) do PLANO_F7 R1, a parte determinística): com
 * os sites construídos de verdade (`local/dist/<jogo>/game`, privado — pulado sem eles), a fonte versionada
 * (`createVersionedSlideSource`) devolve, para TODOS os slides de todas as seções, o MESMO slide resolvido que a fonte
 * de hoje (`createFetchSlideSource`), e o resolvedor que troca de versão (`versionedAssetResolver`) devolve as MESMAS
 * URLs que o de hoje para todas as imagens desses slides (3 tamanhos) e toda a mídia — sem nenhuma releitura do
 * `build.json` e sem aviso de asset desconhecido. O e2e `e2e-f7-games.test.ts` joga os mesmos sites no Edge. Só IDs e
 * números no relatório.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertValidProject,
  collectImageRefs,
  validateBuildManifest,
  type AssetId,
  type BuildManifest,
  type Project,
  type SlideId,
} from '@vnbobo/format';
import { createFetchSlideSource } from '../../runtime/src/dom/source.ts';
import { createVersionedSlideSource } from '../../runtime/src/dom/version-recovery.ts';
import { createBuildAssetResolver } from '../src/assets.ts';
import { versionedAssetResolver } from '../src/version/index.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const GAMES = ['salve', 'jantar', 'subteste'] as const;
const BASE = 'https://jogo.test/game/';
const gameDir = (g: string): string => join(REPO_ROOT, 'local', 'dist', g, 'game');

/** `fetch` sobre a pasta `game/` construída (só leitura), com contagem por arquivo. */
function fileFetch(dir: string, calls: Map<string, number>) {
  return (url: string): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> => {
    const rel = url.slice(BASE.length);
    calls.set(rel, (calls.get(rel) ?? 0) + 1);
    const file = join(dir, rel);
    if (!existsSync(file))
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(new Error('404')) });
    const text = readFileSync(file, 'utf8');
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(text) as unknown) });
  };
}

const SIZES = [undefined, { w: 120, h: 90 }, { w: 960, h: 540 }] as const;

describe('R1 — sem regressão nos dados dos 3 jogos (fonte e resolvedor versionados × os de hoje)', () => {
  for (const game of GAMES) {
    it.skipIf(!existsSync(join(gameDir(game), 'build.json')))(
      `${game}: todos os slides resolvidos iguais, as mesmas URLs, 0 releitura`,
      async () => {
        const dir = gameDir(game);
        const project: Project = assertValidProject(JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')));
        const mv = validateBuildManifest(JSON.parse(readFileSync(join(dir, 'build.json'), 'utf8')));
        if (!mv.ok) throw new Error('build.json inválido');
        const manifest: BuildManifest = mv.value;
        const plainCalls = new Map<string, number>();
        const verCalls = new Map<string, number>();
        const plain = createFetchSlideSource(BASE, project, { manifest, fetch: fileFetch(dir, plainCalls) });
        const versioned = createVersionedSlideSource(BASE, project, { manifest, fetch: fileFetch(dir, verCalls) });
        const events: string[] = [];
        versioned.on((e) => events.push(e.type === 'log' ? `${e.level}: ${e.message}` : e.type));
        const plainAssets = createBuildAssetResolver(manifest, BASE);
        const verAssets = versionedAssetResolver(manifest, BASE);
        const unknown: AssetId[] = [];
        verAssets.onUnknown((a) => unknown.push(a));
        const t0 = performance.now();
        let slides = 0;
        let failedBoth = 0;
        let refs = 0;
        const diff: string[] = [];
        for (const ch of project.chapters)
          for (const sec of ch.sections)
            for (const id of sec.slides as readonly SlideId[]) {
              const a = await plain.resolved(id).then(
                (r) => ({ ok: true as const, r }),
                (e: unknown) => ({ ok: false as const, e: String(e) }),
              );
              const b = await versioned.resolved(id).then(
                (r) => ({ ok: true as const, r }),
                (e: unknown) => ({ ok: false as const, e: String(e) }),
              );
              slides++;
              if (!a.ok || !b.ok) {
                if (a.ok !== b.ok || (!a.ok && !b.ok && a.e !== b.e)) diff.push(`${id}: erro diferente`);
                else failedBoth++;
                continue;
              }
              if (JSON.stringify(a.r) !== JSON.stringify(b.r)) diff.push(`${id}: resolvido diferente`);
              for (const ref of collectImageRefs(b.r.slide)) {
                refs++;
                for (const size of SIZES)
                  if (plainAssets.imageUrl(ref, size) !== verAssets.imageUrl(ref, size))
                    diff.push(`${id}: URL de imagem`);
              }
            }
        const imageUnknown = unknown.length;
        // mídia (áudio/vídeo): o player só pede `mediaUrl` para elas
        let media = 0;
        for (const [asset, entry] of Object.entries(project.assets) as [AssetId, { kind: string }][]) {
          if (entry.kind === 'image') continue;
          media++;
          if (plainAssets.mediaUrl(asset) !== verAssets.mediaUrl(asset)) diff.push(`${asset}: URL de mídia`);
        }
        const ms = Math.round(performance.now() - t0);
        const st = versioned.stats().versions;
        console.log(
          `[R1] ${game}: ${slides} slides (${failedBoth} falham nas duas), ${refs} imagens × ${SIZES.length} tamanhos, ` +
            `${media} mídias; desconhecidos ${imageUnknown}/${unknown.length}; diferenças ${diff.length}; releituras ${st.rereads}; 404 ${st.notFound}; ` +
            `pedidos ${[...plainCalls.values()].reduce((x, y) => x + y, 0)} × ${[...verCalls.values()].reduce((x, y) => x + y, 0)}; ${ms} ms`,
        );
        expect(diff.slice(0, 5)).toEqual([]);
        expect(failedBoth).toBe(0);
        expect(st).toMatchObject({ rereads: 0, swaps: 0, removed: 0, notFound: 0 });
        expect(verCalls.get('build.json') ?? 0).toBe(0);
        expect(events.filter((e) => !e.startsWith('debug'))).toEqual([]);
        expect(unknown).toEqual([]);
        expect([...verCalls.entries()].sort()).toEqual([...plainCalls.entries()].sort());
      },
      600_000,
    );
  }
});
