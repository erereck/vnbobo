/**
 * ACEITAÇÃO DA F7 (AC1 — `docs/PLANO_F7.md`): roda, em sequência, cada parte num PROCESSO próprio (build, porta,
 * cópias e hospedagens falsas próprias) e grava o placar em `local/.cache/editor/F7-AC1/run-<data>.json`:
 *
 * - `erick`  — (a) `F7-AC1-erick.ts --rounds 3` (o caminho do Erick, 3 rodadas verdes SEGUIDAS);
 * - `friend` — (b) `F7-AC1-friend.ts` (o caminho do amigo no pacote portátil extraído fora do repositório);
 * - `d2p`    — (d) `F7-D2-portable.ts` (publicar no GitHub falso pelo servidor do PACOTE, sem Node/Git: o canário na
 *   saída do servidor do pacote — um processo filho —, no navegador, no projeto, no site, no cofre e nos objetos git);
 * - `update` — o atualizador do pacote portátil (`F7-U1-update.ts`; `--stage`/`--old-zip` passam adiante);
 * - `guards` — (c)/(d) os contratos: guardas do servidor (S0), "sem rede" (deploy, atualização, imagens), canário do
 *   `@vnbobo/deploy` (Vitest);
 * - `i2`     — (d) originais somente leitura no navegador (`F7-I2-import.ts --only A,G,H`: a guarda recusa a pasta
 *   do jogo e destinos dentro dela; sha256 + data dos originais lidos antes = depois);
 * - `e14`    — (c) os roteiros do E14 (`run-all.ts --rounds 1`);
 * - `v08`    — (c) a aceitação da F5 (`V08-chapter`, `V08-play`, `V08-restyle`, `V08-refit`, `V08-salve`,
 *   `V08-verify`);
 * - `l11`    — (c) a aceitação da F6 (`L11-friend`, `L11-jantar`, `L11-heli`).
 *
 * Os roteiros da W7 dos 3 jogos (privados, `local/`) e o portão GLOBAL (`npm run typecheck && npm test && npm run
 * lint`) rodam à parte (registro no CONTRACT do editor, seção AC1).
 *
 * Uso: `node packages/editor/e2e/F7-AC1-run.ts [--only erick,friend,d2p,update,guards,i2,e14,v08,l11] [--stage <pasta>]
 * [--old-zip <zip>] [--headed]`. Sai com 1 se QUALQUER parte falhar (as outras continuam, para o placar ficar completo).
 *
 * Dono: AC1 (F7).
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { machineLoad } from './E14-lib.ts';
import { AC1_OUT } from './F7-AC1-lib.ts';
import { EDITOR_DIR, REPO_ROOT } from './support.ts';

const args = process.argv.slice(2);
const arg = (n: string): string | undefined => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : undefined);
const only = arg('--only')?.split(',') ?? null;
const headed = args.includes('--headed') ? ['--headed'] : [];
const stage = arg('--stage');
const oldZip = arg('--old-zip');

interface Step {
  readonly id: string;
  readonly part: string;
  readonly cmd: string;
  readonly argv: string[];
}

const node = (script: string, ...rest: string[]): Pick<Step, 'cmd' | 'argv'> => ({
  cmd: process.execPath,
  argv: [join(EDITOR_DIR, 'e2e', script), ...rest, ...headed],
});
const vitest = (...files: string[]): Pick<Step, 'cmd' | 'argv'> => ({
  cmd: process.execPath,
  argv: [join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...files],
});

const STEPS: Step[] = [
  { id: 'erick', part: '(a) o caminho do Erick ×3', ...node('F7-AC1-erick.ts', '--rounds', '3') },
  { id: 'friend', part: '(b) o caminho do amigo', ...node('F7-AC1-friend.ts') },
  {
    id: 'd2p',
    part: '(d) canário na saída do servidor do PACOTE (GitHub falso pelo portátil)',
    ...node('F7-D2-portable.ts'),
  },
  {
    id: 'update',
    part: 'o atualizador do portátil',
    ...node('F7-U1-update.ts', ...(stage ? ['--stage', stage] : []), ...(oldZip ? ['--old-zip', oldZip] : [])),
  },
  {
    id: 'guards',
    part: '(c)/(d) guardas, sem rede, canário',
    ...vitest(
      'packages/editor/test/f7-server-guard.test.ts',
      'packages/deploy/test/no-network.test.ts',
      'packages/editor/test/update-no-network.test.ts',
      'packages/editor/test/image-tools-no-network.test.ts',
      'packages/deploy/test/canary.test.ts',
      'packages/deploy/test/canary-flow.test.ts',
    ),
  },
  { id: 'i2', part: '(d) originais somente leitura no navegador', ...node('F7-I2-import.ts', '--only', 'A,G,H') },
  { id: 'e14', part: '(c) roteiros do E14', ...node('run-all.ts', '--rounds', '1') },
  { id: 'v08', part: '(c) V08 — capítulo', ...node('V08-chapter.ts') },
  { id: 'v08', part: '(c) V08 — jogar no Android', ...node('V08-play.ts') },
  { id: 'v08', part: '(c) V08 — reestilizar', ...node('V08-restyle.ts') },
  { id: 'v08', part: '(c) V08 — reajustar', ...node('V08-refit.ts') },
  { id: 'v08', part: '(c) V08 — Salve', ...node('V08-salve.ts') },
  { id: 'v08', part: '(c) V08 — verificador', ...node('V08-verify.ts') },
  { id: 'l11', part: '(c) L11 — amigo', ...node('L11-friend.ts') },
  { id: 'l11', part: '(c) L11 — JANTAR', ...node('L11-jantar.ts') },
  { id: 'l11', part: '(c) L11 — Heli', ...node('L11-heli.ts') },
];

function run(step: Step): Promise<{ code: number; ms: number; tail: string }> {
  return new Promise((done) => {
    const t0 = performance.now();
    const child = spawn(step.cmd, step.argv, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const keep = (d: Buffer): void => {
      out = (out + d.toString()).slice(-8000);
      process.stdout.write(d);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('close', (code) =>
      done({ code: code ?? 1, ms: Math.round(performance.now() - t0), tail: out.slice(-2000) }),
    );
  });
}

const startedAt = new Date().toISOString();
const board: Record<string, unknown>[] = [];
let failures = 0;
for (const step of STEPS) {
  if (only && !only.includes(step.id)) continue;
  const load = await machineLoad();
  console.log(`\n=== ${step.part} (carga ${load} %) ===`);
  const r = await run(step);
  if (r.code !== 0) failures++;
  board.push({
    id: step.id,
    part: step.part,
    ok: r.code === 0,
    ms: r.ms,
    loadBefore: load,
    ...(r.code ? { tail: r.tail } : {}),
  });
}
const path = join(AC1_OUT, `run-${startedAt.slice(0, 19).replace(/[:T]/g, '-')}.json`);
writeFileSync(path, `${JSON.stringify({ startedAt, failures, board }, null, 2)}\n`);
console.log('\nPlacar da AC1:');
for (const b of board)
  console.log(`${b['ok'] ? 'ok    ' : 'FALHOU'} ${String(b['part'])} (${Math.round(Number(b['ms']) / 1000)} s)`);
console.log(failures ? `\n${failures} parte(s) FALHARAM — ${path}` : `\nTudo verde: ${board.length} partes — ${path}`);
process.exit(failures ? 1 : 0);
