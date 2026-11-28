/**
 * Portão POR TAREFA (agentes das ondas): typecheck + testes + formatação SÓ do que é seu,
 * para que o vermelho de outro agente não bloqueie você. O portão GLOBAL
 * (`npm run typecheck && npm test && npm run lint`) é do arquiteto e da T13.
 *
 * Uso:
 *   npm run gate -- runtime                                   (pacote inteiro)
 *   npm run gate -- importer --paths packages/importer/src/text packages/importer/test/text-body.test.ts
 *
 * Passos: `scripts/typecheck.ts <pasta do pacote>` → `vitest run --project <nome>` (+ `<nome>-e2e` se houver
 * `vitest.e2e.config.ts`) →
 * `prettier --check <caminhos>` (padrão: a pasta do pacote).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const pkgArg = args[0];
if (!pkgArg || pkgArg.startsWith('--')) {
  console.error('Uso: npm run gate -- <pacote> [--paths <caminhos…>]');
  process.exit(2);
}
const candidates = [pkgArg, join('packages', pkgArg), join('tools', pkgArg)];
const pkgDir = candidates.find((c) => existsSync(join(root, c, 'package.json')));
if (!pkgDir) {
  console.error(`Pacote não encontrado: ${pkgArg}`);
  process.exit(2);
}
const pathsIdx = args.indexOf('--paths');
const paths = pathsIdx >= 0 ? args.slice(pathsIdx + 1) : [pkgDir];
const project = basename(pkgDir);
const bin = (pkg: string, file: string): string => join(root, 'node_modules', pkg, file);

function step(label: string, cmd: string[]): Promise<boolean> {
  return new Promise((done) => {
    console.log(`\n== ${label}`);
    const child = spawn(process.execPath, cmd, { cwd: root, stdio: 'inherit' });
    child.on('close', (code) => done(code === 0));
  });
}

// Testes no Edge do pacote ficam num projeto à parte (`vitest.e2e.config.ts`, nome `<pacote>-e2e`): entram junto.
const projects = existsSync(join(root, pkgDir, 'vitest.e2e.config.ts')) ? [project, `${project}-e2e`] : [project];
const results = [
  await step(`typecheck ${pkgDir}`, [join(root, 'scripts', 'typecheck.ts'), pkgDir]),
  await step(`vitest --project ${projects.join(' --project ')}`, [
    bin('vitest', 'vitest.mjs'),
    'run',
    ...projects.flatMap((p) => ['--project', p]),
  ]),
  await step(`prettier --check ${paths.join(' ')}`, [bin('prettier', 'bin/prettier.cjs'), '--check', ...paths]),
];
const ok = results.every(Boolean);
console.log(ok ? `\nPortão da tarefa OK (${pkgDir}).` : `\nPortão da tarefa FALHOU (${pkgDir}).`);
process.exit(ok ? 0 : 1);
