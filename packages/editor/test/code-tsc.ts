/**
 * Apoio dos testes de TIPOS da guia Desenvolvedor (L10): compila arquivos com o TypeScript 7 DO REPOSITÓRIO
 * (`node_modules/typescript/bin/tsc`, o mesmo do portão) numa pasta temporária com os tipos GERADOS
 * (`src/code/dts.ts` — `scripts/vnbobo.d.ts`, `vnbobo-kit.d.ts`, `tsconfig.json`), como o servidor faz.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { generatedTypeFiles } from '../src/code/dts.ts';
import { parseTscOutput, type ScriptDiagnostic } from '../src/code/protocol.ts';
import { REPO_ROOT } from './support.ts';

export const TSC = join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

export interface TscRun {
  readonly code: number;
  readonly out: string;
  readonly diagnostics: readonly ScriptDiagnostic[];
  readonly ms: number;
}

/**
 * Compila `files` (caminhos relativos à pasta do "projeto": `scripts/…`) com o `tsconfig` gerado — ou com
 * `tsconfig` próprio, se dado (outro caminho, `paths` extras).
 */
export function compileScripts(files: Readonly<Record<string, string>>, tsconfig?: object): TscRun {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-l10-tsc-'));
  try {
    for (const [p, t] of Object.entries({ ...generatedTypeFiles(), ...files })) {
      const abs = join(dir, ...p.split('/'));
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, t);
    }
    if (tsconfig) writeFileSync(join(dir, 'scripts', 'tsconfig.json'), JSON.stringify(tsconfig, null, 2));
    const t0 = performance.now();
    const r = spawnSync(process.execPath, [TSC, '-p', join('scripts', 'tsconfig.json'), '--pretty', 'false'], {
      cwd: dir,
      encoding: 'utf8',
      windowsHide: true,
    });
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    return { code: r.status ?? 1, out, diagnostics: parseTscOutput(out), ms: performance.now() - t0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** O `tsconfig.json` gerado, com `paths` a mais (os fontes REAIS do repositório) e `include` próprio. */
export function generatedTsconfigWith(paths: Record<string, string[]>, include?: string[]): object {
  const base = JSON.parse(generatedTypeFiles()['scripts/tsconfig.json']!) as {
    compilerOptions: { paths: Record<string, string[]> } & Record<string, unknown>;
    include: string[];
  };
  return {
    ...base,
    compilerOptions: { ...base.compilerOptions, paths: { ...base.compilerOptions.paths, ...paths } },
    include: include ?? base.include,
  };
}

const src = (...p: string[]): string =>
  join(REPO_ROOT, 'packages', ...p)
    .split('\\')
    .join('/');

/** `paths` dos fontes reais (formato, núcleo do runtime, kit dos minigames). */
export const REAL_PATHS: Record<string, string[]> = {
  '@vnbobo/format': [src('format', 'src', 'index.ts')],
  '@vnbobo/runtime/core': [src('runtime', 'src', 'core', 'index.ts')],
  '@vnbobo/modules/kit': [src('modules', 'src', 'kit', 'index.ts')],
};
