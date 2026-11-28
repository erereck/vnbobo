// @vitest-environment node
/**
 * O pacote com versões DE VERDADE, em processos (Windows): o `VNbobo.cmd` gerado (`package-files.ts`) roda o Node
 * desta máquina com o servidor de verdade (`launcher/updatable.ts` + `dev/update-route.ts`), contra o servidor de
 * atualização FALSO e versões SINTÉTICAS assinadas por chaves EFÊMERAS:
 *
 * - abre → aviso em ≤ 5 s → "Atualizar" (pedido com a guarda) → o servidor sai com 75 → o `VNbobo.cmd` abre a versão
 *   nova na MESMA porta (a origem do navegador é a chave do IndexedDB) → "Voltar à versão anterior";
 * - versão nova que não abre → o `VNbobo.cmd` volta sozinho para a anterior, que avisa na mesma porta;
 * - pacote ANTIGO (sem versões) + o zip novo descompactado por cima → os projetos continuam; `node\` e `app\` do
 *   antigo saem na 1ª abertura (só se tiverem só o que o antigo punha lá);
 * - o `VNbobo.cmd` em pastas que o cmd estranha (`VNbobo-portatil (1)`, `Ze & Cia`, `%`, acento): o ramo do DUPLO
 *   CLIQUE (sem `VNBOBO_JANELA`, como o Explorador abre) e o laço do 75 + a volta pelo `pendente.txt`.
 *
 * Os projetos ficam numa pasta temporária (`--projects`), nunca em `Documentos\VNbobo`.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PENDING_FILE, VERSIONS_DIR } from '../launcher/update/config.ts';
import { readCurrent, readState } from '../launcher/update/layout.ts';
import { vnboboCmd } from '../launcher/update/package-files.ts';
import { cachedNodeExe, syntheticStage } from '../launcher/testing/synthetic.ts';
import type { UpdateStartReply, UpdateStatus } from '../src/update/protocol.ts';
import { treeHash, updateScenario, versionsListing, type UpdateScenario } from './update-support.ts';

// processos de verdade (cmd + Node + o servidor): no portão com a máquina disputada (outros agentes + um roteiro no
// Edge ao mesmo tempo) o caso "versão nova que NÃO abre" levou 183 s (medido, 18/10) — os prazos de cada espera
// continuam curtos; este é só o teto do caso inteiro
vi.setConfig({ testTimeout: 300_000 });

interface RunningPackage {
  readonly proc: ChildProcess;
  output(): string;
  /** Endereço do ÚLTIMO servidor que abriu (`http://localhost:<porta>/`). */
  port(): number | null;
  ports(): number[];
  waitExit(): Promise<number | null>;
  kill(): void;
}

const running: RunningPackage[] = [];
let sc: UpdateScenario | null = null;
afterEach(async () => {
  for (const r of running.splice(0)) r.kill();
  await new Promise((ok) => setTimeout(ok, 300));
  await sc?.cleanup();
  sc = null;
});

/** Roda o `VNbobo.cmd` do pacote (sem a janela minimizada: `VNBOBO_JANELA=1`), com projetos e cache temporários. */
function runPackage(pkg: string, projects: string, cache: string): RunningPackage {
  const cmd = join(pkg, 'VNbobo.cmd');
  const proc = spawn(
    process.env['ComSpec'] ?? 'cmd.exe',
    ['/d', '/s', '/c', `""${cmd}" --no-open --port 0 --projects "${projects}" --cache "${cache}""`],
    {
      env: { ...process.env, VNBOBO_JANELA: '1', VNBOBO_TEST: '1' },
      windowsVerbatimArguments: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  let out = '';
  proc.stdout?.on('data', (d: Buffer) => (out += d.toString()));
  proc.stderr?.on('data', (d: Buffer) => (out += d.toString()));
  const exited = new Promise<number | null>((ok) => proc.on('exit', (c) => ok(c)));
  const ports = (): number[] => [...out.matchAll(/Endereço: http:\/\/localhost:(\d+)\//g)].map((m) => Number(m[1]));
  const r: RunningPackage = {
    proc,
    output: () => out,
    ports,
    port: () => ports().at(-1) ?? null,
    waitExit: () => exited,
    kill: () => {
      if (proc.pid && proc.exitCode === null)
        spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    },
  };
  running.push(r);
  return r;
}

async function until<T>(
  what: string,
  fn: () => Promise<T | null | undefined> | T | null | undefined,
  ms: number,
): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`esperando ${what} (${ms} ms)`);
    await new Promise((ok) => setTimeout(ok, 100));
  }
}

/** CPU da máquina (todos os núcleos) desde a chamada, em % — a máquina é compartilhada com outros agentes. */
function cpuSince(): () => number {
  const snap = (): { idle: number; total: number } =>
    cpus().reduce(
      (a, c) => ({
        idle: a.idle + c.times.idle,
        total: a.total + c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq,
      }),
      { idle: 0, total: 0 },
    );
  const a = snap();
  return () => {
    const b = snap();
    const total = b.total - a.total;
    return total > 0 ? Math.round(100 * (1 - (b.idle - a.idle) / total)) : 0;
  };
}

/**
 * As metas de TEMPO (aviso ≤ 5 s, Atualizar ≤ 30 s) valem com a máquina folgada; com a CPU tomada (o portão de
 * todos os pacotes, outros agentes) vale só o teto — medido no portão de 18/10 com a CPU a 100 %: aviso em 6,7 s. A
 * medida que conta, com a carga registrada, é a do roteiro no Edge (`e2e/F7-U1-update.ts`).
 */
const BUSY_CPU = 80;
const timeLimit = (meta: number, ceiling: number, cpu: number): number => (cpu >= BUSY_CPU ? ceiling : meta);

async function status(port: number): Promise<UpdateStatus | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/__vnbobo/update/status`);
    return r.ok ? ((await r.json()) as UpdateStatus) : null;
  } catch {
    return null;
  }
}

async function post(port: number, action: string): Promise<{ status: number; body: UpdateStartReply }> {
  const r = await fetch(`http://127.0.0.1:${port}/__vnbobo/update/${action}`, {
    method: 'POST',
    headers: { 'X-VNbobo-Editor': '1', 'Content-Type': 'application/json' },
    body: '{}',
  });
  return { status: r.status, body: (await r.json()) as UpdateStartReply };
}

function projectsDir(work: string): string {
  const dir = join(work, 'Documentos', 'VNbobo');
  mkdirSync(join(dir, 'meu-jogo', 'chapters', 'cap1'), { recursive: true });
  writeFileSync(
    join(dir, 'meu-jogo', 'project.json'),
    JSON.stringify({ format: 'novelo/1', id: 'meu-jogo', title: 'Meu Jogo', chapters: [] }),
  );
  writeFileSync(join(dir, 'meu-jogo', 'chapters', 'cap1', 'abertura.json'), '{"slides":[]}');
  return dir;
}

/**
 * Pacote mínimo SÓ para o `VNbobo.cmd` (sem o servidor de verdade): cada versão tem o Node desta máquina e um
 * `server.mjs` que anota a versão em `ordem.log` (com os argumentos e o `VNBOBO_JANELA` que recebeu), faz o que o
 * teste pede (trocar `atual.txt`, criar `pendente.txt`) e sai com o código pedido.
 */
function cmdOnlyPackage(
  root: string,
  versions: Record<string, { exit: number; current?: string; pending?: string }>,
  current: string,
): string {
  const log = join(root, 'ordem.log');
  const J = JSON.stringify;
  for (const [version, v] of Object.entries(versions)) {
    const dir = join(root, VERSIONS_DIR, version);
    mkdirSync(join(dir, 'node'), { recursive: true });
    mkdirSync(join(dir, 'app'), { recursive: true });
    linkSync(cachedNodeExe(), join(dir, 'node', 'node.exe'));
    writeFileSync(
      join(dir, 'app', 'server.mjs'),
      [
        "import { appendFileSync, writeFileSync } from 'node:fs';",
        `appendFileSync(${J(log)}, JSON.stringify({ v: ${J(version)}, argv: process.argv.slice(2), janela: process.env.VNBOBO_JANELA ?? null }) + '\\n');`,
        v.current ? `writeFileSync(${J(join(root, 'atual.txt'))}, ${J(`${v.current}\r\n`)});` : '',
        v.pending ? `writeFileSync(${J(join(root, VERSIONS_DIR, PENDING_FILE))}, ${J(`${v.pending}\r\n`)});` : '',
        `process.exit(${v.exit});`,
        '',
      ].join('\n'),
    );
  }
  writeFileSync(join(root, 'VNbobo.cmd'), vnboboCmd());
  writeFileSync(join(root, 'atual.txt'), `${current}\r\n`);
  return log;
}

const readLog = (log: string): { v: string; argv: string[]; janela: string | null }[] =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { v: string; argv: string[]; janela: string | null })
    : [];

/** Como o Explorador abre um `.cmd` (`cmd /c ""<caminho>" <args>"`), sem nenhuma variável do VNbobo. */
function explorerRun(cmd: string, args: string, env: NodeJS.ProcessEnv): ReturnType<typeof spawnSync> {
  return spawnSync(process.env['ComSpec'] ?? 'cmd.exe', ['/d', '/s', '/c', `""${cmd}" ${args}"`], {
    env,
    windowsVerbatimArguments: true,
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
  });
}

/** Nomes de pasta comuns no Windows que o cmd estranha fora de aspas (o 2º download vira "… (1)"). */
const ODD_FOLDERS = ['VNbobo-portatil (1)', 'Ze & Cia', 'Zé (cópia) 100%'];

describe.skipIf(process.platform !== 'win32')('VNbobo.cmd em pastas com ")", "&", "%" e acento', () => {
  const dirs: string[] = [];
  const work = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'vnbobo-u1-cmd-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it.each(ODD_FOLDERS)('duplo clique (sem VNBOBO_JANELA) abre a versão de atual.txt — pasta "%s"', async (folder) => {
    const root = join(work(), folder, 'VNbobo');
    const log = cmdOnlyPackage(root, { '0.8.0': { exit: 0 } }, '0.8.0');
    const env = { ...process.env };
    delete env['VNBOBO_JANELA'];
    // sem argumentos (o duplo clique) e com argumentos entre aspas que também têm ")" e "&"
    for (const args of ['', `--no-open --projects "${join(root, '..', 'Meus (jogos) & cia')}"`]) {
      rmSync(log, { force: true });
      const r = explorerRun(join(root, 'VNbobo.cmd'), args, env);
      expect(r.status, `${String(r.stderr)}`).toBe(0);
      expect(String(r.stderr).trim()).toBe('');
      // o ramo do duplo clique abre a janela minimizada (start) e sai: o "servidor" roda lá
      const got = await until('o servidor da janela minimizada rodar', () => readLog(log)[0], 20_000);
      expect(got.v).toBe('0.8.0');
      expect(got.janela).toBe('1');
      expect(got.argv).toEqual(args ? ['--no-open', '--projects', join(root, '..', 'Meus (jogos) & cia')] : []);
    }
  });

  it.each(ODD_FOLDERS)(
    'saída 75 abre de novo; versão nova que não abre → volta pelo pendente.txt — pasta "%s"',
    (folder) => {
      const root = join(work(), folder, 'VNbobo');
      // a 0.7.0 faz o papel do "Atualizar" (atual.txt → 0.9.0, pendente.txt → 0.8.0) e sai com 75; a 0.9.0 não
      // abre (sai com 1 e o pendente.txt continua lá); o VNbobo.cmd volta para a 0.8.0, que abre e termina
      const log = cmdOnlyPackage(
        root,
        { '0.7.0': { exit: 75, current: '0.9.0', pending: '0.8.0' }, '0.9.0': { exit: 1 }, '0.8.0': { exit: 0 } },
        '0.7.0',
      );
      const r = explorerRun(join(root, 'VNbobo.cmd'), '--no-open', { ...process.env, VNBOBO_JANELA: '1' });
      expect(r.status, `${String(r.stderr)}`).toBe(0);
      expect(readLog(log).map((l) => l.v)).toEqual(['0.7.0', '0.9.0', '0.8.0']);
      expect(readLog(log).every((l) => l.argv.join(' ') === '--no-open')).toBe(true);
      expect(String(r.stdout)).toMatch(/A versao nova nao abriu: voltando para a anterior/);
      expect(readFileSync(join(root, 'atual.txt'), 'utf8').trim()).toBe('0.8.0');
      expect(existsSync(join(root, VERSIONS_DIR, PENDING_FILE))).toBe(false);
    },
  );
});

describe.skipIf(process.platform !== 'win32')('VNbobo.cmd + servidor de verdade', () => {
  it('aviso ≤ 5 s; Atualizar → abre na versão nova na MESMA porta; Voltar → a anterior; projetos iguais', async () => {
    // descompactado numa pasta "… (1)" (o 2º download do mesmo zip): o caminho com ")" não pode quebrar o .cmd
    sc = await updateScenario({ version: '0.8.0', runnable: true }, { folder: 'VNbobo-portatil (1)' });
    await sc.release({ version: '0.9.0', runnable: true, notes: ['Novidade de verdade'] });
    const projects = projectsDir(sc.work);
    const before = treeHash(projects);
    const t0 = Date.now();
    const cpuNotice = cpuSince();
    const pkg = runPackage(sc.pkg, projects, join(sc.work, 'cache'));
    const port = await until('o servidor abrir', () => pkg.port(), 30_000);
    const s1 = await until('o aviso', async () => ((await status(port))?.available ? status(port) : null), 15_000);
    const noticeMs = Date.now() - t0;
    const noticeCpu = cpuNotice();
    expect(s1?.version).toBe('0.8.0');
    expect(s1?.available?.version).toBe('0.9.0');
    expect(noticeMs).toBeLessThanOrEqual(timeLimit(5_000, 20_000, noticeCpu));
    expect(existsSync(join(sc.pkg, VERSIONS_DIR, PENDING_FILE))).toBe(false);

    // Atualizar (pedido confiável) → 202 → o servidor sai com 75 → o VNbobo.cmd abre a 0.9.0 na MESMA porta
    const t1 = Date.now();
    const cpuRestart = cpuSince();
    const a = await post(port, 'apply');
    expect(a.status).toBe(202);
    const s2 = await until(
      'a versão nova responder',
      async () => {
        const s = await status(port);
        return s?.version === '0.9.0' && !s.restarting ? s : null;
      },
      60_000,
    );
    const restartMs = Date.now() - t1;
    const restartCpu = cpuRestart();
    expect(restartMs).toBeLessThanOrEqual(timeLimit(30_000, 60_000, restartCpu));
    expect(pkg.ports()).toEqual([port, port]);
    expect(s2.previous).toBe('0.8.0');
    expect(readCurrent(sc.layout)).toBe('0.9.0');
    await until('a troca ser confirmada', () => !existsSync(join(sc?.pkg ?? '', VERSIONS_DIR, PENDING_FILE)), 10_000);
    expect(readState(sc.layout).switching).toBeNull();
    expect(pkg.output()).toMatch(/abrindo de novo na versão 0\.9\.0/);

    // Voltar à versão anterior → 0.8.0, na mesma porta
    const b = await post(port, 'rollback');
    expect(b.status).toBe(202);
    await until(
      'a anterior responder',
      async () => {
        const s = await status(port);
        return s?.version === '0.8.0' && !s.restarting ? s : null;
      },
      60_000,
    );
    expect(readCurrent(sc.layout)).toBe('0.8.0');
    expect(pkg.ports()).toEqual([port, port, port]);
    expect(treeHash(projects)).toEqual(before);
    console.log(
      `[U1] aviso ${noticeMs} ms (CPU da máquina ${noticeCpu} %); Atualizar → versão nova respondendo em ${restartMs} ms (CPU ${restartCpu} %)`,
    );
  });

  it('versão nova que NÃO abre → o VNbobo.cmd volta para a anterior, que avisa (switch-failed) na mesma porta', async () => {
    const s = await updateScenario({ version: '0.8.0', runnable: true }, { folder: 'Ze & Cia (2)' });
    sc = s;
    // a 0.9.0 publicada quebra ao abrir (sintaxe boa: passa no `node --check` antes da troca)
    await s.release({ version: '0.9.0', runnable: true, breakServer: true });
    const projects = projectsDir(s.work);
    const pkg = runPackage(s.pkg, projects, join(s.work, 'cache'));
    const port = await until('o servidor abrir', () => pkg.port(), 30_000);
    await until('o aviso', async () => (await status(port))?.available, 15_000);
    expect((await post(port, 'apply')).status).toBe(202);
    const back = await until(
      'a anterior voltar com o aviso',
      async () => {
        const st = await status(port);
        return st?.version === '0.8.0' && st.error ? st : null;
      },
      60_000,
    );
    expect(back.error?.code).toBe('switch-failed');
    expect(back.error?.message).toMatch(/0\.9\.0 não abriu/);
    expect(readCurrent(s.layout)).toBe('0.8.0');
    expect(pkg.output()).toMatch(/A versao nova nao abriu: voltando para a anterior/);
    expect(pkg.output()).toMatch(/quebrada de propósito/);
    await until('a versão quebrada sair de versoes/', () => !versionsListing(s.layout).includes('0.9.0'), 10_000);
    expect(readState(s.layout).previous).toBeNull();
    expect(readState(s.layout).switching).toBeNull();
  });

  it('a entrada com versões num pacote SEM versões (o zip de hoje com o gancho ligado) = o portátil de sempre, sem atualização', async () => {
    const s = await updateScenario({ version: '0.8.0' });
    sc = s;
    const stage = syntheticStage({ dir: join(s.work, 'antigo'), runnable: true });
    const projects = projectsDir(s.work);
    const proc = spawn(
      join(stage, 'node', 'node.exe'),
      [
        join(stage, 'app', 'server.mjs'),
        '--no-open',
        '--port',
        '0',
        '--projects',
        projects,
        '--cache',
        join(s.work, 'c'),
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, VNBOBO_TEST: '1' } },
    );
    let out = '';
    proc.stdout?.on('data', (d: Buffer) => (out += d.toString()));
    proc.stderr?.on('data', (d: Buffer) => (out += d.toString()));
    running.push({
      proc,
      output: () => out,
      ports: () => [],
      port: () => null,
      waitExit: () => new Promise((ok) => proc.on('exit', (c) => ok(c))),
      kill: () => void proc.kill(),
    });
    const port = await until('o servidor abrir', () => Number(/localhost:(\d+)/.exec(out)?.[1] ?? 0) || null, 30_000);
    expect(await status(port)).toMatchObject({ mode: 'repo', available: null });
    const list = (await (await fetch(`http://127.0.0.1:${port}/__vnbobo/api/projects`)).json()) as { id: string }[];
    expect(list.map((p) => p.id)).toEqual(['meu-jogo']);
    expect((await post(port, 'apply')).body.error?.code).toBe('not-portable');
  });

  it('pacote ANTIGO + zip novo por cima: os projetos ficam; node\ e app\ do antigo saem; arquivo estranho = não mexe', async () => {
    const s = await updateScenario({ version: '0.8.0', runnable: true });
    sc = s;
    const projects = projectsDir(s.work);
    const before = treeHash(projects);
    // o pacote antigo, na mesma pasta: node\ + app\ ficaram (o zip novo foi descompactado por cima)
    const old = (name: string, data = name): void => {
      mkdirSync(join(s.pkg, name, '..'), { recursive: true });
      writeFileSync(join(s.pkg, name), data);
    };
    const oldNode = (): void => {
      mkdirSync(join(s.pkg, 'node'), { recursive: true });
      linkSync(cachedNodeExe(), join(s.pkg, 'node', 'node.exe'));
    };
    oldNode();
    for (const f of [
      'app/server.mjs',
      'app/chunks/a.mjs',
      'app/web/index.html',
      'app/player/index.html',
      'app/LICENSE',
    ])
      old(f);
    cpSync(join(s.pkg, VERSIONS_DIR, '0.8.0', 'app', 'node_modules'), join(s.pkg, 'app', 'node_modules'), {
      recursive: true,
    });
    const pkg = runPackage(s.pkg, projects, join(s.work, 'cache'));
    const port = await until('o servidor abrir', () => pkg.port(), 30_000);
    const list = (await (await fetch(`http://127.0.0.1:${port}/__vnbobo/api/projects`)).json()) as { id: string }[];
    expect(list.map((p) => p.id)).toEqual(['meu-jogo']);
    await until(
      'as pastas antigas saírem',
      () => !existsSync(join(s.pkg, 'app')) && !existsSync(join(s.pkg, 'node')),
      10_000,
    );
    for (const f of ['VNbobo.cmd', 'COMO_USAR.txt', 'LEIA-ME.txt', 'atual.txt', VERSIONS_DIR])
      expect(existsSync(join(s.pkg, f)), f).toBe(true);
    expect(treeHash(projects)).toEqual(before);
    pkg.kill();
    await pkg.waitExit();

    // com um arquivo que NÃO é do pacote antigo dentro de app\: nada é apagado
    old('app/server.mjs');
    old('app/meu-arquivo.txt', 'algo da pessoa');
    oldNode();
    const pkg2 = runPackage(s.pkg, projects, join(s.work, 'cache'));
    await until('o servidor abrir', () => pkg2.port(), 30_000);
    await new Promise((ok) => setTimeout(ok, 500));
    expect(readFileSync(join(s.pkg, 'app', 'meu-arquivo.txt'), 'utf8')).toBe('algo da pessoa');
    expect(existsSync(join(s.pkg, 'node', 'node.exe'))).toBe(true);
    expect(treeHash(projects)).toEqual(before);
  });
});
