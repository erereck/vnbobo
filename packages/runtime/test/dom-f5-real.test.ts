/**
 * F5 (P01), critério (e) — os 3 jogos importados SEM nenhuma diferença pela fonte que resolve: cada slide
 * de cada jogo (lidos de `local/projects/<id>/`, só leitura; `skipIf` sem eles; mensagens só com IDs) sai
 * da fonte por fetch (pedaços como os do build) como o MESMO objeto cru (0 cópias), igual ao JSON, sem
 * campo da F5, e o resolvedor termina com `size` 0. O tempo da resolução por slide é medido (registro).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SECTION_CHUNK_SLIDES, hasF5Fields, type Project, type SectionFile } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { createFetchSlideSource } from '../src/dom/source.ts';
import { chunkedFiles } from './f5-support.ts';

const PROJECTS = process.env['VNBOBO_PROJECTS_DIR'] ?? resolve(import.meta.dirname, '../../../local/projects');
const GAME_IDS = ['subteste', 'salve', 'jantar'].filter((id) => existsSync(join(PROJECTS, id, 'project.json')));

describe.skipIf(GAME_IDS.length === 0)('(e) os 3 jogos importados pela fonte que resolve (local/projects)', () => {
  for (const id of GAME_IDS) {
    it(`${id}: todo slide = o MESMO objeto cru, igual ao JSON, sem campo da F5; resolvedor vazio`, async () => {
      const dir = join(PROJECTS, id);
      const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
      const sections: SectionFile[] = [];
      for (const ch of project.chapters)
        for (const sec of ch.sections)
          sections.push(JSON.parse(readFileSync(join(dir, sec.file), 'utf8')) as SectionFile);
      const raw = new Map(sections.flatMap((s) => s.slides.map((x) => [x.id, x] as const)));
      const files = chunkedFiles(project, sections, SECTION_CHUNK_SLIDES);
      const src = createFetchSlideSource('/g/', project, {
        manifest: files.manifest,
        fetch: files.fetch,
        maxChunks: 8,
      });
      let n = 0;
      let resolveMs = 0;
      let worst = 0;
      for (const ch of project.chapters)
        for (const sec of ch.sections)
          for (const sid of sec.slides) {
            const a = await src.get(sid);
            const r = await src.resolved(sid);
            const st = src.stats();
            resolveMs += st.lastResolveMs;
            worst = Math.max(worst, st.lastResolveMs);
            expect(r.slide, sid).toBe(a); // a MESMA referência (nenhuma cópia)
            expect(hasF5Fields(a), sid).toBe(false);
            expect(r.line).toBeNull();
            expect(a, sid).toEqual(raw.get(sid));
            expect(st.resolverSize, sid).toBe(0);
            n++;
          }
      expect(n).toBe(raw.size);
      console.log(
        `[P01 (e)] ${id}: ${n} slides, resolverSize 0, resolução ${(resolveMs / n).toFixed(4)} ms/slide (pior ${worst.toFixed(3)} ms)`,
      );
    }, 300_000);
  }
});
