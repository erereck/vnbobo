/**
 * Gera `src/presets.data.ts` a partir do `presetShapeDefinitions.xml` (ECMA-376), que vem
 * como string no pacote `modern-openxml` (MIT, devDependency): import
 * `modern-openxml/presetShapeDefinitions`.
 *
 * Saída (commitada; o pacote não depende do XML em runtime):
 *   export const PRESET_DEFINITIONS: Record<string, PresetDefinition> = { rect: {...}, ... }
 * onde PresetDefinition = { av: [nome, fmla][], gd: [nome, fmla][], rect?: [l,t,r,b],
 *                           paths: { w?, h?, fill?, stroke?, cmds: [...] }[] }
 * (tipos em `src/types.ts`; parser, validação e errata em `presets-source.ts`).
 *
 * Uso: `npm run gen:presets -w @vnbobo/geometry` (ou `node scripts/gen-presets.ts --check`
 * para só conferir se o arquivo commitado está em dia).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadPresetSource, parsePresetDefinitions, renderPresetsModule } from './presets-source.ts';

const target = resolve(import.meta.dirname, '../src/presets.data.ts');
const { xml, info } = loadPresetSource();
const parsed = parsePresetDefinitions(xml);
const text = renderPresetsModule(parsed, info);

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(target, 'utf8');
  } catch {
    // arquivo ausente = desatualizado
  }
  if (current !== text) {
    console.error('src/presets.data.ts está DESATUALIZADO: rode `npm run gen:presets -w @vnbobo/geometry`.');
    process.exit(1);
  }
  console.log(`src/presets.data.ts em dia (${parsed.definitions.size} presets).`);
} else {
  writeFileSync(target, text, 'utf8');
  console.log(`Gerado ${target}: ${parsed.definitions.size} presets, ${(text.length / 1024).toFixed(1)} KB.`);
  for (const n of parsed.notes) console.log(`  nota: ${n}`);
}
