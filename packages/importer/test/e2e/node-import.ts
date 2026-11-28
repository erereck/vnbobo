/**
 * A importação de referência no NODE para a medida do Worker (I1): a entrada Node (`importProject` = o núcleo + os
 * arquivos abertos SÓ PARA LEITURA + `node:crypto`), SEM gravar — a métrica do plano ("tempo = só a importação").
 * Roda num processo próprio para o `maxRSS` ser só desta importação. Uso (pelo `worker-harness.ts`):
 *   node test/e2e/node-import.ts '<json NodeImportConfig>'
 * Imprime UMA linha JSON (`NodeImportResult`). Com `filesOut`, grava os textos do projeto (`projectFiles`) lá.
 *
 * Dono: I1 (F7).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { assertValidPatchFile, type PatchFile } from '@vnbobo/format';
import { importProject, projectFiles } from '../../src/index.ts';
import { loadProfile } from '../fixtures/profiles/index.ts';
import type { NodeImportConfig } from './worker-harness.ts';

const cfg = JSON.parse(process.argv[2] ?? '{}') as NodeImportConfig;
const patches: PatchFile[] = [];
if (cfg.patchesDir)
  for (const f of readdirSync(cfg.patchesDir)
    .filter((n) => n.endsWith('.json'))
    .sort())
    patches.push(assertValidPatchFile(JSON.parse(readFileSync(join(cfg.patchesDir, f), 'utf8'))));
let maxRetained = 0;
const t0 = performance.now();
const r = await importProject({
  projectId: cfg.projectId,
  title: cfg.title,
  sources: cfg.sources,
  outDir: join(process.cwd(), 'nao-usado'),
  profile: loadProfile(cfg.profile),
  ...(cfg.dataDir ? { dataDir: cfg.dataDir } : {}),
  ...(patches.length ? { patches } : {}),
  ...(cfg.only ? { only: cfg.only } : {}),
  write: false,
  now: () => new Date(cfg.nowIso),
});
const ms = performance.now() - t0;
maxRetained = r.stats?.media.maxRetained ?? 0;
if (cfg.filesOut)
  for (const f of projectFiles(r)) {
    const target = join(cfg.filesOut, ...f.path.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, f.text);
  }
const ru = process.resourceUsage();
process.stdout.write(
  `${JSON.stringify({
    ms: Math.round(ms),
    maxRSSMiB: Math.round(ru.maxRSS / 1024),
    slides: r.sections.reduce((n, s) => n + s.slides.length, 0),
    assets: Object.keys(r.project.assets).length,
    mediaBytes: r.report.weight.mediaBytes,
    maxRetained,
    timing: r.stats?.timing,
  })}\n`,
);
