/**
 * Integração com os projetos IMPORTADOS de verdade (só na máquina do Erick; `local/` é privado e
 * fica fora do git). Pulado enquanto `vnbobo import` (T02/T11/T13) não gravar o projeto.
 * Nada daqui é copiado para o repositório: o teste só mede e imprime números.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  assertValidProject,
  assertValidSectionFile,
  hasF5Fields,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { verifyProject } from '../src/index.ts';
import { buildModel } from '../src/model.ts';

const projects = fileURLToPath(new URL('../../../local/projects/', import.meta.url));

function load(id: string): { project: Project; sections: SectionFile[] } {
  const dir = `${projects}${id}/`;
  const project = assertValidProject(JSON.parse(readFileSync(`${dir}project.json`, 'utf8')));
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) =>
      assertValidSectionFile(JSON.parse(readFileSync(`${dir}${s.file}`, 'utf8')), { f5: 'accept' }),
    ),
  );
  return { project, sections };
}

/** Só um capítulo (para medir o ep3 isolado, como pede o critério da T09). */
function onlyChapter(p: { project: Project; sections: SectionFile[] }, chapter: string) {
  const ch = p.project.chapters.find((c) => c.id === chapter);
  if (!ch) throw new Error(`capítulo ${chapter} não existe`);
  return {
    project: { ...p.project, chapters: [ch], start: ch.start },
    sections: p.sections.filter((s) => s.chapter === chapter),
  };
}

for (const id of ['subteste', 'salve', 'jantar']) {
  const present = existsSync(`${projects}${id}/project.json`);
  describe.skipIf(!present)(`projeto importado: ${id}`, () => {
    it('verifica o projeto inteiro e imprime os números por capítulo', { timeout: 120_000 }, () => {
      const p = load(id);
      const t0 = performance.now();
      const all = verifyProject(p.project, p.sections);
      const ms = performance.now() - t0;
      const nav = verifyProject(p.project, p.sections, { moduleOutcomes: 'none' });
      const pct = (a: number, b: number): string => `${b ? Math.round((100 * a) / b) : 0}%`;
      const lines = (all.chapters ?? []).map((c, i) => {
        const n = nav.chapters?.[i];
        const end = `fim ${c.endReachable ? 'alcançável' : 'NÃO alcançável'} (só navegação: ${n?.endReachable ? 'sim' : 'não'})`;
        return `${c.id}: ${c.reachable}/${c.slides} alcançáveis (${pct(c.reachable, c.slides)}; só navegação ${pct(n?.reachable ?? 0, c.slides)}), ${c.deadEnds} becos, ${end}`;
      });
      console.info(`[verify ${id}] ${Math.round(ms)} ms; ${JSON.stringify(all.counts)}\n  ${lines.join('\n  ')}`);
      expect(all.summary.reachable).toBeGreaterThan(0);
    });

    it(
      'F5 (P03): sem campo da F5, slides = as MESMAS referências do cru, 0 achado vn.*, 0 alsoIn',
      { timeout: 120_000 },
      () => {
        const p = load(id);
        // os importados "em migração" não têm F5 (a compactação da V07 só roda em projeto `owned`)
        if (p.sections.some((f) => f.slides.some(hasF5Fields))) {
          console.info(`[verify ${id}] o projeto já tem campos da F5: conferência "sem F5" pulada`);
          return;
        }
        const m = buildModel(p.project, p.sections);
        expect(m.slides).toBe(m.raw);
        expect(m.resolutions.size + m.shared.size + m.resolver.size).toBe(0);
        const r = verifyProject(p.project, p.sections);
        expect(r.issues.filter((i) => i.code.startsWith('vn.') || i.alsoIn !== undefined)).toEqual([]);
      },
    );

    // o critério é a VERIFICAÇÃO (< 2 s); ler e validar o SUB inteiro do disco (antes do relógio) passou dos 5 s
    // padrão do vitest com a máquina carregada (W13) — por isso o prazo do teste é largo, como o dos vizinhos
    it.skipIf(id !== 'subteste')('ep3 isolado em < 2 s', { timeout: 120_000 }, () => {
      const p = onlyChapter(load(id), 'ep3');
      const t0 = performance.now();
      verifyProject(p.project, p.sections);
      const ms = performance.now() - t0;
      console.info(`[verify subteste/ep3] ${Math.round(ms)} ms`);
      expect(ms).toBeLessThan(2000);
    });
  });
}
