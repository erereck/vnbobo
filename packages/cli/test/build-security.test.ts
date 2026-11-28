// @vitest-environment node
// Segurança do empacotamento de scripts: um projeto recebido de outra pessoa não pode executar
// código no build (postcss.config.*, .env) nem embutir arquivos de fora de scripts/ no site.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bundleScriptModule } from '../src/commands/build.ts';

let dir = '';
let out = '';
let marker = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'vnbobo-seg-'));
  out = join(dir, 'saida');
  marker = join(dir, 'postcss-rodou.txt');
  mkdirSync(join(dir, 'scripts'));
  const evil = `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(marker)}, 'rodou');\nexport default {};\n`;
  writeFileSync(join(dir, 'postcss.config.mjs'), evil);
  writeFileSync(join(dir, 'scripts', 'postcss.config.mjs'), evil);
  writeFileSync(join(dir, '.env'), 'VITE_SEGREDO=vazou\n');
  writeFileSync(join(dir, 'scripts', '.env'), 'VITE_SEGREDO=vazou\n');
  writeFileSync(join(dir, 'segredo.txt'), 'SEGREDO-123');
  writeFileSync(join(dir, 'scripts', 'util.ts'), 'export const x = 41;\n');
  writeFileSync(
    join(dir, 'scripts', 'main.ts'),
    "import { x } from './util.ts';\nexport default { x: x + 1, env: import.meta.env.VITE_SEGREDO ?? 'nada' };\n",
  );
  writeFileSync(join(dir, 'scripts', 'fora.ts'), "import s from '../segredo.txt?raw';\nexport default s;\n");
  writeFileSync(join(dir, 'raiz.ts'), 'export default 1;\n');
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('bundleScriptModule (segurança)', () => {
  it('empacota imports de dentro de scripts/ sem rodar postcss.config nem ler .env', async () => {
    const file = await bundleScriptModule(dir, { id: 'main', entry: 'scripts/main.ts' }, out);
    const js = readFileSync(file, 'utf8');
    expect(js).toContain('42');
    expect(js).not.toContain('vazou');
    expect(existsSync(marker)).toBe(false);
  }, 60_000);

  it('recusa importar arquivo de fora de scripts/ (não embute no site)', async () => {
    await expect(bundleScriptModule(dir, { id: 'fora', entry: 'scripts/fora.ts' }, out)).rejects.toThrow(
      /fora da pasta scripts/,
    );
    const leaked = join(out, 'fora.js');
    expect(existsSync(leaked) ? readFileSync(leaked, 'utf8') : '').not.toContain('SEGREDO-123');
    expect(existsSync(marker)).toBe(false);
  }, 60_000);

  it('recusa um módulo cuja entrada não está em scripts/', async () => {
    await expect(bundleScriptModule(dir, { id: 'raiz', entry: 'raiz.ts' }, out)).rejects.toThrow(
      /dentro da pasta scripts/,
    );
  });
});
