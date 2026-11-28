/**
 * Aceitação da F5 — medida B.7 da "Entrada da V08" (docs/PLANO_F5.md): **o verificador com a regra do alvo de toque
 * OCULTO** (W9, fim da onda 2) sobre o capítulo de teste e os 3 jogos importados (`local/projects`, só LIDOS; pulado
 * sem eles): nenhum achado falso nem achado a menos — os 3 jogos com os MESMOS `touch.smallTarget` de antes
 * (157 / 61 / 5) e nenhum outro código que mude; o capítulo de teste sem erro.
 *
 * Node puro (sem navegador). Uso: `node packages/editor/e2e/V08-verify.ts`. Saída: `local/.cache/editor/V08/V08-verify.json`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { WEB_FONTS } from '@vnbobo/fonts';
import { validateSectionFile, type Project, type SectionFile } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { V08_OUT, V08Report } from './V08-lib.ts';
import { REPO_ROOT } from './support.ts';

const report = new V08Report('V08-verify');
/** Os achados de antes (W9, fim da onda 2 — `docs/CONTRATO_MUDANCAS.md`): `touch.smallTarget` por jogo. */
const BEFORE: Record<string, number> = { subteste: 157, jantar: 61, salve: 5 };

function load(dir: string): { project: Project; sections: SectionFile[]; files: Set<string> } {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => {
      const f = JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile;
      const v = validateSectionFile(f, { f5: 'accept' });
      if (!v.ok) throw new Error(`${s.file} inválido`);
      return f;
    }),
  );
  const files = new Set<string>();
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else files.add(relative(dir, p).replaceAll('\\', '/'));
    }
  };
  walk(dir);
  return { project, sections, files };
}

const out: Record<string, unknown> = {};
for (const id of Object.keys(BEFORE)) {
  const dir = join(REPO_ROOT, 'local', 'projects', id);
  if (!existsSync(join(dir, 'project.json'))) {
    out[id] = 'sem local/: pulado';
    continue;
  }
  const t0 = performance.now();
  const { project, sections, files } = load(dir);
  const r = verifyProject(project, sections, { files, freeFontFamilies: Object.keys(WEB_FONTS) });
  const ms = Math.round(performance.now() - t0);
  out[id] = { counts: r.counts, ms };
  const small = r.counts?.['touch.smallTarget'] ?? 0;
  report.check(
    small === BEFORE[id],
    `${id}: touch.smallTarget ${small} (antes ${BEFORE[id]}) — achados ${JSON.stringify(r.counts)} em ${ms} ms`,
  );
}

// o capítulo de teste (o projeto gravado pelo V08-chapter)
const chapterDir = join(V08_OUT, 'project');
if (existsSync(join(chapterDir, 'project.json'))) {
  const { project, sections, files } = load(chapterDir);
  const r = verifyProject(project, sections, { files, freeFontFamilies: Object.keys(WEB_FONTS) });
  const errors = r.issues.filter((i) => i.severity === 'error');
  out['capitulo'] = { counts: r.counts, issues: r.issues.map((i) => `${i.severity} ${i.code} ${i.slideId ?? ''}`) };
  report.check(
    errors.length === 0,
    `capítulo de teste: 0 erro (achados ${JSON.stringify(r.counts)})`,
    errors.slice(0, 5),
  );
} else out['capitulo'] = 'rode o V08-chapter antes';
report.set('verify', out);
const res = report.write();
console.log(`\nV08-verify: ${res.passed}/${res.total} — ${res.path}`);
process.exit(res.ok ? 0 : 1);
