/**
 * W16 — a exportação pública PRONTA para o autor: o portão da cópia repete SÓ os arquivos que falharam (uma vez,
 * sozinhos; uma falha de verdade falha de novo), o item 8 do checklist com as duas rodadas (sem e com `local/`) e o
 * veredito "pronta"/"não pronta" com os passos do autor (repositório novo, 1 commit, o push dele); o espelho dos
 * terceiros reaproveitado entre exportações (mesmo carimbo: MOVIDO, não montado de novo). Tudo sintético: o `npm test`
 * e o `vitest` são scripts de mentira numa pasta temporária.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLabel, evaluateChecklist, gateSummary, type Checklist, type GateRun } from '../src/checklist.ts';
import {
  EXPORT_MARKER,
  GATE_RETRY_MAX_FILES,
  WIN_DLL_INIT_FAILED,
  checkExportOut,
  driftLabel,
  exportVerdict,
  isStarved,
  mountNodeModules,
  nodeModulesStamp,
  parseVitestErrors,
  parseVitestFailures,
  prepareExportOut,
  recordMirror,
  removeTree,
  renderExportReport,
  runGate,
  takeMirror,
  thirdPartyOutside,
  treeDrift,
  type GateOptions,
  type SourceStamp,
  type VerdictInput,
} from '../src/export.ts';
import { scanTarget } from '../src/scan.ts';
import { dirTarget } from '../src/sources.ts';
import { synthMatcher, tempDir } from './support.ts';

const write = (file: string, content: string): void => {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
};

const ANSI_FAIL = (project: string, rest: string): string =>
  `\u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m \u001b[30m\u001b[45m ${project} \u001b[49m\u001b[39m ${rest}`;

describe('arquivos que falharam numa saída do Vitest com projetos', () => {
  it('teste, suíte que não carregou, .tsx e projeto -e2e; sem repetir', () => {
    const out = [
      ANSI_FAIL('cli', 'test/play-edge.test.ts [ packages/cli/test/play-edge.test.ts ]'),
      ANSI_FAIL('cli', 'test/scripts.test.ts\u001b[2m > \u001b[22mdesempenho > Heli sintético'),
      ANSI_FAIL('cli', 'test/scripts.test.ts > outro caso'),
      ANSI_FAIL('editor', 'test/painel.test.tsx > Desfazer'),
      ANSI_FAIL('fidelity-e2e', 'test/e2e-fixture.test.ts > no Edge'),
      ' ✓ cli test/ok.test.ts (3 tests)',
      ' Test Files  4 failed | 10 passed (14)',
    ].join('\n');
    expect(parseVitestFailures(out)).toEqual([
      { project: 'cli', file: 'test/play-edge.test.ts' },
      { project: 'cli', file: 'test/scripts.test.ts' },
      { project: 'editor', file: 'test/painel.test.tsx' },
      { project: 'fidelity-e2e', file: 'test/e2e-fixture.test.ts' },
    ]);
    expect(parseVitestFailures(' Test Files  10 passed (10)\n')).toEqual([]);
  });
});

/** As chamadas ao `vitest` de mentira (uma linha JSON por chamada). */
const argsCalls = (out: string): string[][] =>
  readFileSync(join(out, 'args.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as string[]);

/**
 * Pasta de mentira com `npm test` (imprime falhas e sai com 1) e o `vitest` do `node_modules` (acrescenta os argumentos
 * de cada chamada em `args.jsonl` e passa ou falha conforme `again`).
 */
function fakeCopy(failures: { project: string; file: string }[], again: 'passa' | 'falha'): string {
  const out = tempDir('gate');
  write(join(out, 'package.json'), JSON.stringify({ name: 'copia', private: true, scripts: { test: 'node t.mjs' } }));
  const lines = [
    ...failures.map((f) => ` FAIL  ${f.project}  ${f.file} > caso`),
    ` Test Files  ${failures.length} failed | 5 passed (${failures.length + 5})`,
    `      Tests  ${failures.length} failed | 40 passed | 3 skipped (${failures.length + 43})`,
  ];
  write(join(out, 't.mjs'), `console.log(${JSON.stringify(lines.join('\n'))});\nprocess.exitCode = 1;\n`);
  for (const f of failures) write(join(out, 'packages', f.project.replace(/-e2e$/, ''), 'package.json'), '{}');
  write(
    join(out, 'node_modules', 'vitest', 'vitest.mjs'),
    [
      "import { appendFileSync } from 'node:fs';",
      `appendFileSync(${JSON.stringify(join(out, 'args.jsonl'))}, JSON.stringify(process.argv.slice(2)) + '\\n');`,
      again === 'passa'
        ? "console.log(' Test Files  1 passed (1)\\n      Tests  7 passed (7)');"
        : "console.log(' Test Files  1 failed (1)\\n      Tests  1 failed | 6 passed (7)'); process.exitCode = 1;",
      '',
    ].join('\n'),
  );
  return out;
}

describe('portão na cópia: repete SÓ os arquivos que falharam, uma vez', () => {
  const failures = [
    { project: 'editor', file: 'test/painel.test.tsx' },
    { project: 'fidelity-e2e', file: 'test/e2e-fixture.test.ts' },
  ];

  it('falha de carga (verde sozinho): o passo vale pela repetição e a 1ª rodada fica registrada', async () => {
    const out = fakeCopy(failures, 'passa');
    try {
      const g = await runGate(out, join(out, 'logs'), () => {}, ['test']);
      expect(g.ok).toBe(true);
      expect(g.steps).toMatchObject([{ script: 'test', code: 0, firstCode: 1 }]);
      expect(g.tests).toMatchObject({ failed: 2, passed: 40 });
      // `fidelity-e2e` → a pasta `fidelity` (aqui em packages/; no repositório, tools/fidelity)
      // as contagens da repetição são a SOMA das duas rodadas sozinhas
      expect(g.retry).toMatchObject({
        files: ['packages/editor/test/painel.test.tsx', 'packages/fidelity/test/e2e-fixture.test.ts'],
        code: 0,
        tests: { passed: 14, failed: 0, filesPassed: 2, filesFailed: 0 },
      });
      // cada arquivo SOZINHO: um `vitest` por arquivo, um depois do outro, com o projeto dele
      const calls = argsCalls(out);
      expect(calls).toEqual([
        ['run', '--project', 'editor', 'packages/editor/test/painel.test.tsx'],
        ['run', '--project', 'fidelity-e2e', 'packages/fidelity/test/e2e-fixture.test.ts'],
      ]);
      expect(existsSync(join(out, 'logs', 'gate-test.log'))).toBe(true);
      const again = readFileSync(join(out, 'logs', 'gate-test-repeticao.log'), 'utf8');
      expect(again).toMatch(/===== packages\/editor\/test\/painel\.test\.tsx \(editor\): código 0 em \d+ s =====/);
      expect(again).toMatch(/===== packages\/fidelity\/test\/e2e-fixture\.test\.ts \(fidelity-e2e\): código 0/);
    } finally {
      removeTree(out);
    }
  });

  it('falha de verdade (falha de novo sozinho): vermelho', async () => {
    const out = fakeCopy(failures, 'falha');
    try {
      const g = await runGate(out, join(out, 'logs'), () => {}, ['test']);
      expect(g.ok).toBe(false);
      expect(g.steps[0]).toMatchObject({ code: 1, firstCode: 1 });
      expect(g.retry?.code).toBe(1);
      expect(g.retry?.tests).toMatchObject({ failed: 2, passed: 12, filesFailed: 2 });
      expect(argsCalls(out)).toHaveLength(2); // o 1º falhar não pula o 2º (o log diz os dois)
    } finally {
      removeTree(out);
    }
  });

  it(`mais de ${GATE_RETRY_MAX_FILES} arquivos falhando não é carga: sem repetição, vermelho`, async () => {
    const many = Array.from({ length: GATE_RETRY_MAX_FILES + 1 }, (_, i) => ({
      project: 'cli',
      file: `test/t${i}.test.ts`,
    }));
    const out = fakeCopy(many, 'passa');
    try {
      // a repetição de uma exportação ANTERIOR na mesma pasta de logs não fica para enganar
      write(join(out, 'logs', 'gate-test-repeticao.log'), 'velho');
      write(join(out, 'logs', 'outro.txt'), 'não é do portão');
      const g = await runGate(out, join(out, 'logs'), () => {}, ['test']);
      expect(g.ok).toBe(false);
      expect(g.retry).toBeUndefined();
      expect(existsSync(join(out, 'args.jsonl'))).toBe(false);
      expect(existsSync(join(out, 'logs', 'gate-test-repeticao.log'))).toBe(false);
      expect(existsSync(join(out, 'logs', 'outro.txt'))).toBe(true);
    } finally {
      removeTree(out);
    }
  });
});

/** O que o Vitest imprime quando os workers não conseguem nem iniciar (W16, 22/10: a máquina sem recursos). */
const STARVED_OUTPUT = [
  ' FAIL  cli  test/build-scripts.test.ts > pacote portátil SIMULADO',
  'AssertionError: expected 3221225794 to be +0 // Object.is equality',
  '\u001b[31m\u001b[1mError\u001b[22m: [vitest-pool]: Worker forks emitted error.\u001b[39m',
  'Caused by: Error: Worker exited unexpectedly with exit code 3221225794 during starting state',
  ' Test Files  3 failed | 17 passed | 2 skipped (22)',
  '      Tests  1 failed | 240 passed | 22 skipped (263)',
  '     Errors  426 errors',
].join('\n');

/**
 * Cópia de mentira cujo `npm test` imprime, rodada a rodada, as saídas de `rounds` (a última se repete) e sai com o
 * código de cada uma; conta as rodadas num arquivo. O `vitest` do `node_modules` passa (registra que rodou).
 */
function roundsCopy(rounds: { output: string; code: number }[]): string {
  const out = tempDir('gate-rodadas');
  write(join(out, 'package.json'), JSON.stringify({ name: 'copia', private: true, scripts: { test: 'node t.mjs' } }));
  write(join(out, 'packages', 'cli', 'package.json'), '{}');
  write(
    join(out, 't.mjs'),
    [
      "import { existsSync, readFileSync, writeFileSync } from 'node:fs';",
      `const rounds = ${JSON.stringify(rounds)};`,
      `const f = ${JSON.stringify(join(out, 'rodadas.txt'))};`,
      "const n = existsSync(f) ? Number(readFileSync(f, 'utf8')) : 0;",
      'writeFileSync(f, String(n + 1));',
      'const r = rounds[Math.min(n, rounds.length - 1)];',
      'console.log(r.output);',
      'process.exitCode = r.code;',
      '',
    ].join('\n'),
  );
  write(
    join(out, 'node_modules', 'vitest', 'vitest.mjs'),
    [
      "import { appendFileSync } from 'node:fs';",
      `appendFileSync(${JSON.stringify(join(out, 'args.jsonl'))}, JSON.stringify(process.argv.slice(2)) + '\\n');`,
      "console.log(' Test Files  1 passed (1)\\n      Tests  17 passed (17)');",
      '',
    ].join('\n'),
  );
  return out;
}

const GREEN = {
  output: ' Test Files  430 passed | 40 skipped (470)\n      Tests  6000 passed | 300 skipped (6300)',
  code: 0,
};
const FAST: GateOptions = { starvedWaitMs: 5, starvedRetries: 2 };

describe('portão na cópia: a MÁQUINA sem recursos (0xC0000142) não é falha de teste — e não vira verde falso', () => {
  it('isStarved / parseVitestErrors / codeLabel', () => {
    expect(WIN_DLL_INIT_FAILED).toBe(3221225794);
    expect(isStarved(1, STARVED_OUTPUT)).toBe(true);
    expect(isStarved(WIN_DLL_INIT_FAILED, '')).toBe(true); // o `npm run lint` que morreu em 35 ms
    expect(isStarved(-1073741502, '')).toBe(true);
    expect(isStarved(1, 'Error: spawn node EAGAIN')).toBe(true);
    expect(isStarved(1, ' FAIL  cli  test/x.test.ts > caso\nAssertionError: expected 1 to be 2')).toBe(false);
    expect(isStarved(0, STARVED_OUTPUT)).toBe(false); // rodada verde nunca é "perdida"
    expect(parseVitestErrors(STARVED_OUTPUT)).toBe(426);
    expect(parseVitestErrors('\u001b[2m     Errors \u001b[22m \u001b[1m\u001b[31m1 error\u001b[39m')).toBe(1);
    expect(parseVitestErrors(GREEN.output)).toBe(0);
    expect(codeLabel(WIN_DLL_INIT_FAILED)).toBe('3221225794 = 0xC0000142: a máquina não iniciou processos');
    expect(codeLabel(3221225477)).toBe('3221225477 = 0xC0000005');
    expect(codeLabel(1)).toBe('1');
  });

  it('rodada perdida: espera e roda o passo INTEIRO de novo — verde, com a rodada perdida registrada (e o log dela)', async () => {
    const out = roundsCopy([{ output: STARVED_OUTPUT, code: 1 }, GREEN]);
    try {
      const msgs: string[] = [];
      const g = await runGate(out, join(out, 'logs'), (m) => msgs.push(m), ['test'], FAST);
      expect(g.ok).toBe(true);
      expect(readFileSync(join(out, 'rodadas.txt'), 'utf8')).toBe('2');
      expect(g.steps).toEqual([
        {
          script: 'test',
          code: 0,
          ms: expect.any(Number),
          starved: [{ code: 1, ms: expect.any(Number), log: 'gate-test-sem-recursos-1.log' }],
        },
      ]);
      expect(g.tests).toMatchObject({ passed: 6000, filesPassed: 430 });
      expect(g.retry).toBeUndefined(); // nunca a repetição por arquivo com a rodada incompleta
      expect(readFileSync(join(out, 'logs', 'gate-test-sem-recursos-1.log'), 'utf8')).toMatch(/3221225794/);
      expect(readFileSync(join(out, 'logs', 'gate-test.log'), 'utf8')).toMatch(/6000 passed/);
      expect(msgs.join('\n')).toMatch(
        /rodada perdida, a máquina não iniciou processos .* rodando de novo INTEIRO \(1\/2\)/,
      );
      expect(gateSummary(g, 'x')).toMatch(
        /^test ok em \d+ s \[antes: 1 rodada\(s\) perdida\(s\) .*0xC0000142.* gate-test-sem-recursos-1\.log\]/,
      );
    } finally {
      removeTree(out);
    }
  });

  it('a máquina continua sem recursos: depois das repetições, VERMELHO (e só 3 arquivos "falhando" não viram repetição por arquivo)', async () => {
    const out = roundsCopy([{ output: STARVED_OUTPUT, code: 1 }]);
    try {
      const g = await runGate(out, join(out, 'logs'), () => {}, ['test'], FAST);
      expect(g.ok).toBe(false);
      expect(readFileSync(join(out, 'rodadas.txt'), 'utf8')).toBe('3');
      expect(g.steps[0]).toMatchObject({ code: 1, firstCode: 1 });
      expect(g.steps[0]!.starved).toHaveLength(2);
      expect(g.tests).toMatchObject({ passed: 240, errors: 426 });
      expect(g.retry).toBeUndefined();
      expect(existsSync(join(out, 'args.jsonl'))).toBe(false); // o vitest da repetição nunca rodou
      expect(gateSummary(g, 'x')).toMatch(/426 erro\(s\) não tratado\(s\) do Vitest — rodada INCOMPLETA/);
    } finally {
      removeTree(out);
    }
  });

  it('erros não tratados SEM ser falta de recursos: rodada incompleta, sem repetição por arquivo — vermelho', async () => {
    const crashed = [
      ' FAIL  cli  test/a.test.ts > caso',
      'Error: [vitest-pool]: Worker forks emitted error.',
      'Caused by: Error: Worker exited unexpectedly with exit code 1',
      ' Test Files  1 failed | 30 passed (31)',
      '      Tests  1 failed | 300 passed (301)',
      '     Errors  12 errors',
    ].join('\n');
    const out = roundsCopy([{ output: crashed, code: 1 }, GREEN]);
    try {
      const msgs: string[] = [];
      const g = await runGate(out, join(out, 'logs'), (m) => msgs.push(m), ['test'], FAST);
      expect(g.ok).toBe(false);
      expect(readFileSync(join(out, 'rodadas.txt'), 'utf8')).toBe('1');
      expect(g.steps[0]!.starved).toBeUndefined();
      expect(g.retry).toBeUndefined();
      expect(msgs.join('\n')).toMatch(
        /rodada INCOMPLETA \(12 erro\(s\) não tratado\(s\) do Vitest\) — sem repetição por arquivo/,
      );
    } finally {
      removeTree(out);
    }
  });
});

/** Árvore limpa mínima (o mesmo do checklist em `tools.test.ts`). */
function cleanTree(): string {
  const dir = tempDir('arvore-w16');
  const MIT =
    'MIT License\n\nCopyright (c) 2026 Autor\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\n';
  write(join(dir, 'LICENSE'), MIT);
  write(join(dir, 'THIRD_PARTY.md'), '# Terceiros\n\n- @fontsource/nunito — OFL-1.1\n');
  write(join(dir, '.gitignore'), 'node_modules/\nlocal/\n');
  write(join(dir, 'README.md'), '# Engine\n');
  return dir;
}

const gateRun = (ok: boolean, extra: Partial<GateRun> = {}): GateRun => ({
  steps: [
    { script: 'typecheck', code: 0, ms: 30_000 },
    { script: 'test', code: ok ? 0 : 1, ms: 900_000 },
    { script: 'lint', code: 0, ms: 80_000 },
  ],
  tests: { passed: 5600, failed: 0, skipped: 350, todo: 2, filesPassed: 380, filesFailed: 0, filesSkipped: 47 },
  ok,
  ...extra,
});

function checklistFor(dir: string, gate?: GateRun, gateWithLocal?: GateRun): Checklist {
  const scan = scanTarget(dirTarget(dir, 'arvore'), { matcher: synthMatcher() }).result;
  return evaluateChecklist({
    root: dir,
    out: dir,
    scan,
    ...(gate ? { gate } : {}),
    ...(gateWithLocal ? { gateWithLocal } : {}),
    distributed: [scan],
  });
}

describe('item 8 do checklist: as duas rodadas e a repetição listada', () => {
  it('sem local/ verde com 1 arquivo repetido + com local/ verde → ok, e o resultado diz o que repetiu', () => {
    const dir = cleanTree();
    try {
      const sem = gateRun(true, {
        steps: [{ script: 'test', code: 0, ms: 900_000, firstCode: 1 }],
        retry: {
          files: ['packages/editor/test/painel.test.tsx'],
          code: 0,
          ms: 12_000,
          tests: { passed: 19, failed: 0, skipped: 0, todo: 0, filesPassed: 1, filesFailed: 0, filesSkipped: 0 },
        },
      });
      const com = gateRun(true, { steps: [{ script: 'test', code: 0, ms: 1_500_000 }] });
      const item = checklistFor(dir, sem, com).items.find((i) => i.n === 8)!;
      expect(item.status).toBe('ok');
      expect(item.result).toMatch(/^sem local\/: test ok NA REPETIÇÃO/);
      expect(item.result).toMatch(/rodados de novo sozinhos: VERDES .*packages\/editor\/test\/painel\.test\.tsx/);
      expect(item.result).toMatch(/\|\| COM local\/ simulado: test ok em 1500 s/);
      expect(item.title).toMatch(/links físicos/);
      expect(item.title).toMatch(/sem local\/ e, de novo, o npm test COM o local\/ simulado\)$/);
      expect(checklistFor(dir, sem).items.find((i) => i.n === 8)!.title).toMatch(/; sem local\/\)$/);
    } finally {
      removeTree(dir);
    }
  });

  it('com local/ vermelho → falha (com o caminho dos logs)', () => {
    const dir = cleanTree();
    try {
      const item = checklistFor(dir, gateRun(true), gateRun(false)).items.find((i) => i.n === 8)!;
      expect(item.status).toBe('falha');
      expect(item.todo?.join('\n')).toMatch(/gate-com-local/);
    } finally {
      removeTree(dir);
    }
  });
});

describe('veredito da exportação e o relatório para ler', () => {
  const res: VerdictInput['res'] = {
    out: 'C:\\repo\\local\\.cache\\publicar-engine\\2026-10-22\\vnbobo',
    pedidos: [],
    resolveCheck: [{ name: '@vnbobo/format', inside: true, url: 'file:///C:/repo/local/.cache/x' }],
    outsideThirdParty: [],
    vanished: [],
  };
  const base = { res, runs: [], publicDir: 'C:\\Users\\fulano\\Documents\\vnbobo-publico' } as const;

  it('tudo ok → "pronta" e os passos do autor: pasta nova sem node_modules, 1 commit noreply, push dele', () => {
    const dir = cleanTree();
    try {
      const checklist = checklistFor(dir, gateRun(true), gateRun(true));
      expect(checklist.ok).toBe(true);
      const v = exportVerdict({ ...base, scan: { blockingA: 0, blockingFiles: 0 }, checklist, withLocal: 'rodou' });
      expect(v).toMatchObject({ ready: true, status: 'pronta', reasons: [] });
      const steps = v.steps.join('\n');
      expect(steps).toMatch(/robocopy ".*vnbobo" ".*vnbobo-publico" \/E \/XD node_modules/);
      // W16 (fechamento): a versão seguinte ESPELHA (apaga o que saiu da engine) e preserva o .git
      expect(steps).toMatch(/robocopy <cópia nova> ".*vnbobo-publico" \/MIR \/XD node_modules \.git/);
      expect(steps).not.toMatch(/POR CIMA/);
      expect(steps).toMatch(
        /git init -b main; git add -A; git -c user\.email=<id>\+<usuario>@users\.noreply\.github\.com commit/,
      );
      expect(steps).toMatch(/repositório NOVO e VAZIO/);
      expect(steps).toMatch(/git push -u origin main — o push é seu/);
      const md = renderExportReport({
        startedAt: '2026-10-22T13:00:00.000Z',
        out: res.out,
        verdict: v,
        timing: {
          clean: 0,
          copy: 28_000,
          nodeModules: 176_000,
          gate: 1_100_000,
          gateWithLocal: 1_500_000,
          total: 2_900_000,
        },
        checklist,
      });
      expect(md).toMatch(/^# Engine pública: PRONTA\n/);
      expect(md).toMatch(/Tempo total: \*\*48 min 20 s\*\*/);
      expect(md).toMatch(/node_modules \(links físicos\) 2 min 56 s/);
      expect(md).toMatch(/\| 8 \| .* \| ok \| sem local\//);
      expect(md).toMatch(/## O que você faz[\s\S]*1\. Copie a cópia SEM o node_modules/);
    } finally {
      removeTree(dir);
    }
  });

  it('sem portão, com classe A, terceiro fora da cópia ou pedido que não aplicou → "não pronta" com o porquê', () => {
    const dir = cleanTree();
    try {
      const noGate = exportVerdict({
        ...base,
        scan: { blockingA: 0, blockingFiles: 0 },
        checklist: checklistFor(dir),
        withLocal: 'nao-pedido',
      });
      expect(noGate.ready).toBe(false);
      expect(noGate.status).toBe('não pronta');
      expect(noGate.reasons.join('\n')).toMatch(/item 8 \[nao-medido\]: portão não rodado/);
      expect(noGate.reasons.join('\n')).toMatch(/nota: a rodada COM local\/ não foi pedida/);
      expect(noGate.steps).toEqual(['Resolva o que está listado e rode de novo: npm run publicar-engine']);

      const bad = exportVerdict({
        ...base,
        res: {
          ...res,
          outsideThirdParty: ['fflate'],
          pedidos: [{ file: 'x.patch', changed: [], failed: [{ path: 'a.ts', error: 'contexto' }] }],
        },
        scan: { blockingA: 3, blockingFiles: 2 },
        checklist: checklistFor(dir, gateRun(true)),
        runs: [{ what: 'sem local/', code: 1 }],
        withLocal: 'rodou',
      });
      expect(bad.ready).toBe(false);
      const why = bad.reasons.join('\n');
      expect(why).toMatch(/classe A na cópia: 3 em 2/);
      expect(why).toMatch(/pedido x\.patch não aplicou em a\.ts/);
      expect(why).toMatch(/realpath FORA da cópia: fflate/);
      expect(why).toMatch(/Vitest sem local\/: código 1/);

      const noScan = exportVerdict({ ...base, withLocal: 'nao-pedido' });
      expect(noScan.ready).toBe(false);
      expect(noScan.reasons[0]).toMatch(/varredura da cópia não rodou/);
    } finally {
      removeTree(dir);
    }
  });

  it('o repositório que muda DURANTE a exportação (outra tarefa editando): treeDrift acha; o veredito avisa sem bloquear', () => {
    const repoDir = tempDir('drift');
    const dir = cleanTree();
    try {
      for (const p of ['a.ts', 'b.ts', 'c.ts']) write(join(repoDir, 'src', p), p);
      write(join(repoDir, 'local', 'x.json'), '{}'); // nunca exportado: fora da conta
      const stamp = (p: string): [string, SourceStamp] => {
        const st = statSync(join(repoDir, p));
        return [p, { mtimeMs: st.mtimeMs, size: st.size }];
      };
      const snap = new Map(['src/a.ts', 'src/b.ts', 'src/c.ts'].map(stamp));
      expect(treeDrift(repoDir, snap)).toEqual({ changed: [], added: [], removed: [] });
      write(join(repoDir, 'src', 'a.ts'), 'a formatado'); // tamanho
      utimesSync(join(repoDir, 'src', 'c.ts'), new Date(), new Date(Date.now() + 60_000)); // só a data
      rmSync(join(repoDir, 'src', 'b.ts'));
      write(join(repoDir, 'src', 'd.ts'), 'd');
      write(join(repoDir, 'local', 'y.json'), '{}');
      const drift = treeDrift(repoDir, snap);
      expect(drift).toEqual({ changed: ['src/a.ts', 'src/c.ts'], added: ['src/d.ts'], removed: ['src/b.ts'] });
      expect(driftLabel(drift, 3)).toBe('2 mudaram, 1 novos, 1 apagados — src/a.ts, src/c.ts, src/d.ts, …');

      const ok = exportVerdict({
        ...base,
        scan: { blockingA: 0, blockingFiles: 0 },
        checklist: checklistFor(dir, gateRun(true), gateRun(true)),
        withLocal: 'rodou',
        drift,
      });
      expect(ok).toMatchObject({ ready: true, status: 'pronta' });
      expect(ok.reasons.join('\n')).toMatch(/nota: o repositório mudou DURANTE a exportação .* exporte de novo/);
      const red = exportVerdict({
        ...base,
        scan: { blockingA: 0, blockingFiles: 0 },
        checklist: checklistFor(dir, gateRun(false)),
        withLocal: 'rodou',
        drift,
      });
      expect(red.ready).toBe(false);
      expect(red.reasons.join('\n')).toMatch(/pode ser só a edição em andamento de outra tarefa/);
    } finally {
      removeTree(repoDir);
      removeTree(dir);
    }
  });
});

describe('reuso do espelho dos terceiros (mesmo carimbo): MOVIDO para a exportação nova, não montado de novo', () => {
  function repo(): { root: string; exportsDir: string } {
    const root = tempDir('reuso');
    write(join(root, 'node_modules', '.package-lock.json'), '{"lockfileVersion":3}\n');
    write(join(root, 'node_modules', 'lib-a', 'i.js'), 'export default 1;\n');
    write(join(root, 'node_modules', '@escopo', 'b', 'i.js'), 'export default 2;\n');
    write(join(root, 'packages', 'x', 'package.json'), JSON.stringify({ name: '@vnbobo/x' }));
    // `node_modules` ANINHADO de um pacote (como o `packages/editor/node_modules/@vitejs`): montado de novo a cada vez
    write(join(root, 'packages', 'x', 'node_modules', 'dep', 'i.js'), 'export default 3;\n');
    return { root, exportsDir: join(root, 'local', '.cache', 'publicar-engine') };
  }
  /** Uma exportação "completa" (marcador + espelho registrado) numa pasta. */
  function exported(root: string, out: string, stamp: string): void {
    prepareExportOut(root, out);
    write(join(out, 'packages', 'x', 'package.json'), JSON.stringify({ name: '@vnbobo/x' }));
    const ws = [{ name: '@vnbobo/x', dir: join(out, 'packages', 'x') }];
    recordMirror(out, stamp, mountNodeModules(root, out, ws));
  }

  it('de outro dia: a cópia antiga fica reconhecível e sem espelho; caches e junções antigas não vêm junto', () => {
    const { root, exportsDir } = repo();
    try {
      const stamp = nodeModulesStamp(root)!;
      expect(stamp).toMatch(/^node_modules\/\.package-lock\.json#[0-9a-f]{16}$/);
      const day1 = join(exportsDir, '2026-01-01', 'vnbobo');
      const day2 = join(exportsDir, '2026-01-02', 'vnbobo');
      exported(root, day1, stamp);
      write(join(day1, 'node_modules', '.vite', 'vitest', 'results.json'), '{}'); // cache que um teste criou
      expect(takeMirror(root, day2, 'package-lock.json#0000000000000000')).toBeNull(); // carimbo diferente

      checkExportOut(root, day2);
      const taken = takeMirror(root, day2, stamp)!;
      expect(taken.from).toBe(day1);
      // o registro conta SÓ a raiz (o aninhado `dep` é montado de novo e somado à parte)
      expect(taken.record).toMatchObject({ stamp, complete: true, scope: 'raiz', packages: 2, linked: 2 });
      expect(existsSync(join(day1, 'node_modules', 'lib-a'))).toBe(false);
      expect(() => checkExportOut(root, day1)).not.toThrow(); // marcador sem espelho: reconhecível
      expect(JSON.parse(readFileSync(join(day1, EXPORT_MARKER), 'utf8')).nodeModules.movedTo).toMatch(/2026-01-02/);
      prepareExportOut(root, day2);
      write(join(day2, 'packages', 'x', 'package.json'), JSON.stringify({ name: '@vnbobo/x' }));
      const nm = mountNodeModules(root, day2, [{ name: '@vnbobo/x', dir: join(day2, 'packages', 'x') }], {
        reuse: taken,
      });
      // total = a raiz reaproveitada (2) + o aninhado montado agora (1) — uma vez só, não a cada reuso
      expect(nm).toMatchObject({
        reusedFrom: 'local/.cache/publicar-engine/2026-01-01/vnbobo',
        packages: 3,
        linked: 3,
        rootMirror: { packages: 2, linked: 2, copied: 0 },
        junctions: 1,
      });
      expect(existsSync(join(day2, 'packages', 'x', 'node_modules', 'dep', 'i.js'))).toBe(true);
      expect(existsSync(taken.dir)).toBe(false);
      expect(readdirSync(join(day2, 'node_modules')).sort()).toEqual([
        '.novelo-export.json',
        '@escopo',
        '@vnbobo',
        'lib-a',
      ]);
      expect(statSync(join(day2, 'node_modules', 'lib-a', 'i.js')).ino).toBe(
        statSync(join(root, 'node_modules', 'lib-a', 'i.js')).ino,
      );
      expect(thirdPartyOutside(day2)).toEqual([]);
      // a junção @vnbobo/x é a NOVA (para a cópia do dia 2), não a antiga (do dia 1)
      expect(realpathSync(join(day2, 'node_modules', '@vnbobo', 'x'))).toBe(realpathSync(join(day2, 'packages', 'x')));
      // o dia 1 ficou sem espelho; registrado no dia 2, a próxima exportação o tira de lá
      expect(takeMirror(root, join(exportsDir, '2026-01-03', 'vnbobo'), stamp)).toBeNull();
      recordMirror(day2, stamp, nm);
      const day3 = takeMirror(root, join(exportsDir, '2026-01-03', 'vnbobo'), stamp)!;
      expect(day3.from).toBe(day2);
      expect(day3.record).toMatchObject({ scope: 'raiz', packages: 2, linked: 2 }); // não cresce a cada reuso
      renameSync(day3.dir, join(exportsDir, '2026-01-03', 'devolvido')); // só para a limpeza
    } finally {
      removeTree(root);
    }
  });

  it('na mesma pasta (exportar de novo no mesmo dia) e uma pasta em trânsito que sobrou de uma exportação interrompida', () => {
    const { root, exportsDir } = repo();
    try {
      const stamp = nodeModulesStamp(root)!;
      const day = join(exportsDir, '2026-01-05', 'vnbobo');
      exported(root, day, stamp);
      const again = takeMirror(root, day, stamp)!;
      expect(again.from).toBe(day);
      expect(() => prepareExportOut(root, day)).not.toThrow(); // continua uma exportação (o marcador ficou)
      // exportação interrompida: o espelho ficou na pasta em trânsito — a próxima o acha
      const orphan = again.dir;
      expect(existsSync(join(orphan, 'lib-a', 'i.js'))).toBe(true);
      const next = takeMirror(root, day, stamp)!;
      expect(next.from).toBe(orphan);
      expect(existsSync(orphan)).toBe(false);
      renameSync(next.dir, join(exportsDir, '2026-01-05', 'devolvido')); // só para a limpeza
    } finally {
      removeTree(root);
    }
  });

  it('registro antigo (sem scope: somava os aninhados a cada reuso) NÃO é reaproveitado: monta do zero', () => {
    const { root, exportsDir } = repo();
    try {
      const stamp = nodeModulesStamp(root)!;
      const day = join(exportsDir, '2026-01-07', 'vnbobo');
      exported(root, day, stamp);
      const marker = JSON.parse(readFileSync(join(day, EXPORT_MARKER), 'utf8'));
      delete marker.nodeModules.scope;
      marker.nodeModules.packages = 4; // o total inflado de um reuso antigo
      write(join(day, EXPORT_MARKER), JSON.stringify(marker));
      expect(takeMirror(root, day, stamp)).toBeNull();
      expect(existsSync(join(day, 'node_modules', 'lib-a', 'i.js'))).toBe(true); // nada movido
      prepareExportOut(root, day); // a exportação nova apaga a antiga (sem seguir junções) e monta de novo
      write(join(day, 'packages', 'x', 'package.json'), JSON.stringify({ name: '@vnbobo/x' }));
      const nm = mountNodeModules(root, day, [{ name: '@vnbobo/x', dir: join(day, 'packages', 'x') }]);
      expect(nm).toMatchObject({ packages: 3, rootMirror: { packages: 2 } });
      expect(nm.reusedFrom).toBeUndefined();
    } finally {
      removeTree(root);
    }
  });

  it('sem node_modules no repositório: sem carimbo (nada a reaproveitar)', () => {
    const root = tempDir('sem-nm');
    try {
      expect(nodeModulesStamp(root)).toBeNull();
    } finally {
      removeTree(root);
    }
  });
});
