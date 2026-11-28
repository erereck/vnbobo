/**
 * Regras do pacote (dono: S0, arquiteto da F8 — o resto de `test/**` é da F8.03a, menos `rules-*`, `vitrine-*` e
 * `fixtures/aceitacao/**`). O `@vnbobo/screenplay` é PURO (F8_DESENHO §3.1): o `tsconfig.src.json` já recusa os TIPOS
 * do Node/DOM; aqui, os imports e os globais que existiriam nos dois ambientes e o determinismo (§3.10: mesma entrada =
 * mesmos bytes — nada de relógio de parede nem sorteio sem semente). E o barril expõe os pontos do contrato de
 * extensão que a 03b e a 03d usam.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as screenplay from '../src/index.ts';

const SRC = join(import.meta.dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );
}

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const FORBIDDEN: [RegExp, string][] = [
  [/from\s+'node:/, 'import do Node (o disco é da CLI: packages/cli/src/screenplay/**)'],
  [/\brequire\s*\(/, 'require'],
  [/\bprocess\s*\./, 'process (Node)'],
  [/\bMath\.random\s*\(/, 'Math.random (determinismo: RNG com semente)'],
  [/\bDate\.now\s*\(|\bnew Date\s*\(/, 'relógio de parede (determinismo)'],
  [/\b(document|window|navigator|localStorage|sessionStorage|indexedDB)\s*\./, 'DOM/armazenamento do navegador'],
  [/\bfetch\s*\(/, 'fetch'],
  [/from\s+'@vnbobo\/(runtime|render|player|importer|assets|cli|editor|deploy)'/, 'pacote do navegador ou do Node'],
];

describe('@vnbobo/screenplay — pacote (S0)', () => {
  it('src/** é puro e determinístico', () => {
    const problems: string[] = [];
    for (const f of files(SRC)) {
      const code = stripComments(readFileSync(f, 'utf8'));
      for (const [re, why] of FORBIDDEN) if (re.test(code)) problems.push(`${relative(SRC, f)}: ${why}`);
    }
    expect(problems).toEqual([]);
  });

  it('o barril expõe o contrato de extensão e o avaliador das regras (F8_DESENHO §3.1)', () => {
    for (const name of ['registerDirective', 'registerAttribute', 'checkContinuity'] as const)
      expect(typeof screenplay[name], name).toBe('function');
  });
});
