/**
 * I1 (F7), critério (g): o núcleo (`src/core.ts`) e o Worker (`src/worker.ts`) são PUROS — nada de `node:*` (nem de
 * tipos do Node) em nada que eles importem, e os perfis embutidos dos jogos fora. Conferido pelo compilador: um
 * `tsconfig` de pureza (ES2023 sem `@types/node`, + as 4 globais comuns ao Node ≥ 19 e ao Worker) cujas ÚNICAS
 * entradas são os dois arquivos — o compilador segue tudo o que eles importam. Controle positivo: o mesmo programa
 * com um arquivo que usa `node:fs`/`Buffer` FALHA (prova que a checagem morde).
 *
 * CONTORNO (pedido ao arquiteto, CONTRACT.md seção I1): o lugar normativo é `packages/importer/tsconfig.src.json`
 * (que o `scripts/typecheck.ts` acha sozinho); enquanto ele não existe, o tsconfig é montado numa pasta temporária.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const PKG = resolve(import.meta.dirname, '..');
const ROOT = resolve(PKG, '..', '..');
const TSC = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-i1-pure-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** As globais que o núcleo pode usar além do ES2023: existem no Node ≥ 19 E no Worker. */
const GLOBALS = `
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  readonly encoding: string;
  decode(input?: ArrayBufferView | ArrayBuffer, options?: { stream?: boolean }): string;
}
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
declare const performance: { now(): number };
declare function structuredClone<T>(value: T): T;
`;

const posix = (p: string): string => p.replace(/\\/g, '/');

function tsc(name: string, files: string[], args: string[] = []): { code: number; out: string } {
  const dir = join(tmp, name);
  const cfg = join(dir, 'tsconfig.json');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'globals.d.ts'), GLOBALS);
  writeFileSync(
    cfg,
    JSON.stringify({
      extends: posix(join(ROOT, 'tsconfig.base.json')),
      compilerOptions: { types: [], typeRoots: [], lib: ['ES2023'], noEmit: true },
      files: ['./globals.d.ts', ...files.map(posix)],
    }),
  );
  const r = spawnSync(process.execPath, [TSC, '-p', cfg, '--pretty', 'false', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
}

const ENTRIES = [join(PKG, 'src', 'core.ts'), join(PKG, 'src', 'worker.ts')];

describe('pureza do núcleo (typecheck sem Node)', () => {
  it('core.ts + worker.ts compilam sem @types/node e sem DOM', { timeout: 120_000 }, () => {
    const r = tsc('nucleo', ENTRIES);
    expect(r.out.trim()).toBe('');
    expect(r.code).toBe(0);
  });

  it(
    'o programa do núcleo não inclui @types/node, os perfis embutidos nem a entrada Node',
    { timeout: 120_000 },
    () => {
      const r = tsc('lista', ENTRIES, ['--listFilesOnly']);
      expect(r.code).toBe(0);
      const files = r.out
        .split(/\r?\n/)
        .map((l) => posix(l.trim()))
        .filter(Boolean);
      expect(files.some((f) => f.endsWith('/importer/src/pipeline.ts'))).toBe(true);
      expect(files.filter((f) => f.includes('/@types/node/'))).toEqual([]);
      expect(files.filter((f) => f.includes('/importer/src/profiles/'))).toEqual([]);
      for (const nodeOnly of ['/importer/src/import.ts', '/importer/src/pkg/zip.ts', '/importer/src/index.ts'])
        expect(files.filter((f) => f.endsWith(nodeOnly))).toEqual([]);
    },
  );

  it('controle: um módulo com node:fs/Buffer no mesmo programa FALHA', { timeout: 120_000 }, () => {
    const probe = join(tmp, 'sonda.ts');
    writeFileSync(
      probe,
      `import { readFileSync } from 'node:fs';\nexport const a = readFileSync;\nexport const b = Buffer.from('x');\n`,
    );
    const r = tsc('controle', [...ENTRIES, probe]);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/node:fs/);
    expect(r.out).toMatch(/Buffer/);
  });
});
