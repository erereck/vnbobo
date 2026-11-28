/**
 * Suíte de ACEITAÇÃO da F4 no Edge (PLANO_F4, seção E14 — "roteiros verdes 3 vezes seguidas"): roda, em sequência e
 * em RODADAS, a fumaça e os roteiros do E14 — cada um num processo próprio (build de produção próprio, porta livre,
 * cópias em pasta temporária) — e grava o placar em `local/.cache/editor/E14/run-all.json`:
 *
 * - `smoke.ts` (fumaça: ep3 do SUB, teclas seguradas, faixa a 1280/1366, texto interno);
 * - `E14-engineering.ts` (roteiro de engenharia no ep3 importado: editar, mover/girar/redimensionar, duplicar, desfazer,
 *   salvar, reabrir, F5);
 * - `E14-from-scratch.ts` (jogo do zero a partir do modelo "Novela visual", ações contadas, publicar e jogar o site);
 * - `E14-keyboard.ts` (acessibilidade por teclado e as pendências da onda A);
 * - `E14-novice.ts` (as 5 tarefas do teste com pessoas, roteirizadas como novatos);
 * - `E14-portable.ts` (o pacote portátil numa pasta fora do repositório, sem Node no PATH) — na 1ª rodada gera o zip;
 *   nas outras reaproveita o mesmo zip (`--zip`);
 * - `E14-perf.ts` (EDITOR §6, mediana de 3) — só na ÚLTIMA rodada, com `--perf` (é lento e mede, não confere fluxo).
 *
 * Uso: `node packages/editor/e2e/run-all.ts [--rounds 3] [--only engineering,keyboard] [--perf] [--headed]`.
 * Sai com 1 se QUALQUER execução falhar (as outras continuam, para o placar ficar completo).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { E14_OUT, machineLoad } from './E14-lib.ts';
import { EDITOR_DIR, REPO_ROOT } from './support.ts';

const args = process.argv.slice(2);
const ROUNDS = args.indexOf('--rounds') >= 0 ? Number(args[args.indexOf('--rounds') + 1]) : 3;
const only = args.indexOf('--only') >= 0 ? (args[args.indexOf('--only') + 1] ?? '').split(',') : null;
const PERF = args.includes('--perf');
const headed = args.includes('--headed') ? ['--headed'] : [];

interface Step {
  id: string;
  script: string;
  args(round: number): string[];
  /** JSON que o roteiro grava (para o placar). */
  json(round: number): string;
}

const zipDir = join(tmpdir(), 'vnbobo-e14-run-all');
mkdirSync(zipDir, { recursive: true });
const zip = join(zipDir, 'VNbobo-portatil.zip');

const STEPS: Step[] = [
  {
    id: 'smoke',
    script: 'smoke.ts',
    args: () => [],
    json: () => join(REPO_ROOT, 'local', '.cache', 'editor', 'smoke', 'smoke.json'),
  },
  ...(['engineering', 'from-scratch', 'keyboard', 'novice'] as const).map((id): Step => ({
    id,
    script: `E14-${id}.ts`,
    args: (r) => ['--run', `r${r}`],
    json: (r) => join(E14_OUT, `${id}-r${r}.json`),
  })),
  {
    id: 'portable',
    script: 'E14-portable.ts',
    // a 1ª rodada gera o pacote e o guarda; as outras usam o mesmo zip
    args: (r) => ['--run', `r${r}`, ...(r > 1 && existsSync(zip) ? ['--zip', zip] : ['--keep-zip', zip])],
    json: (r) => join(E14_OUT, `portable-r${r}.json`),
  },
];

function run(script: string, extra: string[]): Promise<{ code: number; ms: number; tail: string }> {
  return new Promise((done) => {
    const t0 = performance.now();
    const child = spawn(process.execPath, [join(EDITOR_DIR, 'e2e', script), ...extra, ...headed], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const keep = (d: Buffer): void => {
      out = (out + d.toString()).slice(-6000);
      process.stdout.write(d);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('close', (code) =>
      done({ code: code ?? 1, ms: Math.round(performance.now() - t0), tail: out.slice(-1500) }),
    );
  });
}

const board: Record<string, unknown>[] = [];
let failures = 0;
for (let r = 1; r <= ROUNDS; r++) {
  for (const step of STEPS) {
    if (only && !only.includes(step.id)) continue;
    const loadBefore = await machineLoad();
    console.log(`\n=== rodada ${r}/${ROUNDS} · ${step.id} (carga ${loadBefore} %) ===`);
    const res = await run(step.script, step.args(r));
    let summary: unknown = null;
    try {
      const j = JSON.parse(readFileSync(step.json(r), 'utf8')) as {
        ok?: boolean;
        passed?: number;
        total?: number;
        problems?: unknown[];
      };
      summary = j.total !== undefined ? `${j.passed}/${j.total}` : `${(j.problems ?? []).length} problema(s)`;
    } catch {
      summary = 'sem JSON';
    }
    if (res.code !== 0) failures++;
    board.push({
      round: r,
      step: step.id,
      ok: res.code === 0,
      ms: res.ms,
      loadBefore,
      summary,
      ...(res.code ? { tail: res.tail } : {}),
    });
  }
}
if (PERF && (!only || only.includes('perf'))) {
  const loadBefore = await machineLoad();
  console.log(`\n=== desempenho (carga ${loadBefore} %) ===`);
  const res = await run('E14-perf.ts', ['--runs', '3']);
  if (res.code !== 0) failures++;
  board.push({
    round: 'perf',
    step: 'perf',
    ok: res.code === 0,
    ms: res.ms,
    loadBefore,
    ...(res.code ? { tail: res.tail } : {}),
  });
}
const out = { at: new Date().toISOString(), rounds: ROUNDS, failures, board };
writeFileSync(join(E14_OUT, 'run-all.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log('\nPlacar:');
for (const b of board)
  console.log(
    `${b['ok'] ? 'ok    ' : 'FALHOU'} ${String(b['round'])} · ${String(b['step'])} — ${String(b['summary'] ?? '')} (${String(b['ms'])} ms)`,
  );
console.log(failures ? `\n${failures} execução(ões) FALHARAM.` : `\nTudo verde: ${board.length} execuções.`);
process.exit(failures ? 1 : 0);
