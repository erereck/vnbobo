/**
 * Regras do pacote (dono: arquiteto dos minigames; PLANO_F2 §1): o código dos módulos fala SÓ com a
 * API de módulos. Sem DOM/Node (o `tsconfig.src.json` já recusa os TIPOS; aqui os globais que existem
 * nos dois ambientes), sem relógio de parede nem sorteio sem semente (replay, saves reprodutíveis),
 * sem `import` do runtime do navegador. Varre `src/**` (comentários fora).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );
}

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const FORBIDDEN: [RegExp, string][] = [
  [/\bMath\.random\s*\(/, 'Math.random (use ctx.rand / kit rng)'],
  [/\bDate\.now\s*\(|\bnew Date\s*\(/, 'relógio de parede (use dt / ctx.elapsed)'],
  [/\bperformance\.now\s*\(/, 'performance.now (use dt / ctx.elapsed)'],
  [/\bset(Timeout|Interval)\s*\(/, 'setTimeout/setInterval (use ctx.after/every ou Interval)'],
  [/\brequestAnimationFrame\s*\(/, 'requestAnimationFrame (use onTick)'],
  [/\b(document|window|navigator|localStorage|sessionStorage|indexedDB)\s*\./, 'DOM/armazenamento do navegador'],
  [/\bfetch\s*\(/, 'fetch (dados vêm de ctx.table)'],
  [/from\s+'@vnbobo\/runtime'/, "import do runtime do NAVEGADOR (use '@vnbobo/runtime/core')"],
  [/from\s+'@vnbobo\/(render|player|importer|assets|cli|editor)'/, 'pacote fora do núcleo'],
];

describe('pureza dos módulos', () => {
  it('src/** não usa globais proibidos nem pacotes do navegador', () => {
    const problems: string[] = [];
    for (const f of files(SRC)) {
      const code = stripComments(readFileSync(f, 'utf8'));
      for (const [re, why] of FORBIDDEN) if (re.test(code)) problems.push(`${relative(SRC, f)}: ${why}`);
    }
    expect(problems).toEqual([]);
  });
});
