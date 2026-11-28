/**
 * Apoio dos testes do pacote Windows (F8.10): fixtures SINTÉTICAS do formato (`minimal` — título nativo — e `f8` —
 * título desenhado com "Sair") construídas com o player DE VERDADE e empacotadas numa raiz temporária; o "clique" no
 * `<Jogo>.cmd` com o PATH limpo (sem o Node) e o `%LOCALAPPDATA%` temporário (perfil novo do navegador); a lista dos
 * processos DO PACOTE (só `node.exe` cujo executável é o do pacote e `msedge.exe` cujo perfil é o do teste). Nada dos
 * jogos. Os testes só encerram processos achados por esses critérios (nunca outro `node`/Edge da máquina).
 */
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildSite, resolvePlayerDist } from '../src/commands/build.ts';
import { REPO_ROOT, vnboboPaths } from '../src/paths.ts';
import { buildWindowsPackage, cmdOf, type WindowsPackageResult } from '../src/windows/package.ts';
import { BROWSER_ARGS_ENV } from '../src/windows/jogo.ts';

const roots: string[] = [];

/** Raiz temporária nova (apagada por `cleanupWindowsRoots`). */
export function tempRoot(prefix = 'vnbobo-win-'): string {
  const r = mkdtempSync(join(tmpdir(), prefix));
  roots.push(r);
  return r;
}

/** Apaga as raízes (tenta de novo: o Windows demora a soltar os arquivos do perfil do navegador). */
export async function cleanupWindowsRoots(): Promise<void> {
  for (const r of roots.splice(0)) {
    for (let i = 0; i < 20; i++) {
      try {
        rmSync(r, { recursive: true, force: true });
        break;
      } catch {
        await new Promise((d) => setTimeout(d, 500));
      }
    }
  }
}

/** Constrói a fixture do formato (`minimal` ou `f8`) com o player real e monta o pacote Windows. */
export async function fixturePackage(
  fixture: 'minimal' | 'f8',
  root: string,
): Promise<WindowsPackageResult & { siteDir: string }> {
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, fixture);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures', fixture), dir, { recursive: true });
  // a pasta `saves/` da fixture é do editor (não do site)
  rmSync(join(dir, 'saves'), { recursive: true, force: true });
  if (fixture === 'f8') {
    // o "Novo jogo" do título desenhado começa no `start` do projeto: o 1º capítulo de história (na fixture, o `start`
    // é o próprio título — o Novo jogo voltaria a ele)
    const pj = join(dir, 'project.json');
    const project = JSON.parse(readFileSync(pj, 'utf8')) as {
      start: string;
      chapters: { kind?: string; start: string }[];
    };
    project.start = project.chapters.find((c) => c.kind !== 'launcher')?.start ?? project.start;
    writeFileSync(pj, JSON.stringify(project, null, 2));
  }
  const player = await resolvePlayerDist(vnboboPaths(), () => undefined);
  const r = await buildSite(fixture, {
    paths,
    playerDist: player.dir,
    cacheDir: join(paths.cache, 'assets'),
    log: () => undefined,
  });
  const pkg = buildWindowsPackage({ siteDir: r.outDir, out: join(root, 'pacote') });
  return { ...pkg, siteDir: r.outDir };
}

/** O ambiente do "jogador": PATH só com o Windows (sem o Node), `%LOCALAPPDATA%` próprio (perfil novo). */
export function playerEnv(localAppData: string, browserArgs: readonly string[] = []): NodeJS.ProcessEnv {
  const sys = process.env['SystemRoot'] ?? 'C:\\Windows';
  mkdirSync(localAppData, { recursive: true });
  return {
    SystemRoot: sys,
    windir: sys,
    PATH: [join(sys, 'System32'), sys, join(sys, 'System32', 'WindowsPowerShell', 'v1.0')].join(';'),
    PATHEXT: '.COM;.EXE;.BAT;.CMD',
    ComSpec: join(sys, 'System32', 'cmd.exe'),
    TEMP: process.env['TEMP'] ?? tmpdir(),
    TMP: process.env['TMP'] ?? tmpdir(),
    USERPROFILE: process.env['USERPROFILE'] ?? '',
    ProgramFiles: process.env['ProgramFiles'] ?? '',
    'ProgramFiles(x86)': process.env['ProgramFiles(x86)'] ?? '',
    ProgramData: process.env['ProgramData'] ?? '',
    APPDATA: process.env['APPDATA'] ?? '',
    LOCALAPPDATA: localAppData,
    ...(browserArgs.length ? { [BROWSER_ARGS_ENV]: JSON.stringify(browserArgs) } : {}),
  };
}

/** O node do sistema está fora do PATH desse ambiente? (`where node` falha) */
export function nodeOffPath(env: NodeJS.ProcessEnv): boolean {
  const r = spawnSync('cmd.exe', ['/d', '/c', 'where node'], { env, windowsHide: true, encoding: 'utf8' });
  return r.status !== 0;
}

/** "Dois cliques" no `<Jogo>.cmd` da pasta: devolve o instante (ms) e o fim do `cmd` (que sai logo: `start`). */
export function clickCmd(
  folder: string,
  env: NodeJS.ProcessEnv,
  args: readonly string[] = [],
): { t0: number; exited: Promise<number | null> } {
  const cmd = cmdOf(folder);
  const line = `""${cmd}" ${args.join(' ')}"`;
  const t0 = performance.now();
  const child = spawn('cmd.exe', ['/d', '/s', '/c', line], {
    env,
    cwd: folder,
    windowsHide: true,
    windowsVerbatimArguments: true,
    stdio: 'ignore',
  });
  const exited = new Promise<number | null>((r) => child.once('exit', (c) => r(c)));
  return { t0, exited };
}

/** Roda o `node\node.exe app\jogo.mjs` do pacote direto (saída capturada) — a mensagem da porta ocupada. */
export function runProgram(
  folder: string,
  env: NodeJS.ProcessEnv,
  args: readonly string[],
): { status: number | null; out: string } {
  const r = spawnSync(join(folder, 'node', 'node.exe'), [join(folder, 'app', 'jogo.mjs'), ...args], {
    env,
    cwd: folder,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

export interface ProcInfo {
  pid: number;
  name: string;
  exe: string;
  cmd: string;
}

/** Os `node.exe` e `msedge.exe` da máquina (PID, executável, linha de comando) — para FILTRAR os do teste. */
export function listProcs(): ProcInfo[] {
  const script =
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe' OR Name='msedge.exe'\" | " +
    'Select-Object ProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const text = (r.stdout ?? '').trim();
  if (!text) return [];
  const raw = JSON.parse(text) as unknown;
  const arr = (Array.isArray(raw) ? raw : [raw]) as {
    ProcessId: number;
    Name: string;
    ExecutablePath: string | null;
    CommandLine: string | null;
  }[];
  return arr.map((p) => ({ pid: p.ProcessId, name: p.Name, exe: p.ExecutablePath ?? '', cmd: p.CommandLine ?? '' }));
}

const lower = (s: string): string => s.toLowerCase();

/** `node.exe` DO PACOTE (o executável mora na pasta do pacote). */
export function packageNodes(folder: string, procs = listProcs()): ProcInfo[] {
  const exe = lower(join(folder, 'node', 'node.exe'));
  return procs.filter((p) => p.name.toLowerCase() === 'node.exe' && lower(p.exe) === exe);
}

/** `msedge.exe` do perfil do teste (o `%LOCALAPPDATA%` temporário aparece na linha de comando). */
export function profileEdges(localAppData: string, procs = listProcs()): ProcInfo[] {
  const key = lower(localAppData);
  return procs.filter((p) => p.name.toLowerCase() === 'msedge.exe' && lower(p.cmd).includes(key));
}

/** O processo PRINCIPAL do Edge do perfil (sem `--type=`). */
export function mainEdge(localAppData: string, procs = listProcs()): ProcInfo | null {
  return profileEdges(localAppData, procs).find((p) => !p.cmd.includes('--type=')) ?? null;
}

/**
 * "Fechar pelo X": o MESMO pedido que o botão X manda — `WM_SYSCOMMAND`/`SC_CLOSE` na janela principal do processo
 * principal do Edge do jogo. Devolve a janela fechada (o título) ou `null` (o processo não tinha janela).
 */
export function closeLikeX(pid: number): string | null {
  const script = [
    'Add-Type -Namespace VnboboTeste -Name User32 -MemberDefinition \'[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);\'',
    `$p = Get-Process -Id ${pid} -ErrorAction Stop`,
    'if ($p.MainWindowHandle -eq 0) { exit 3 }',
    '[void][VnboboTeste.User32]::PostMessage($p.MainWindowHandle, 0x0112, [IntPtr]0xF060, [IntPtr]0)',
    '$p.MainWindowTitle',
  ].join('; ');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  });
  return r.status === 0 ? (r.stdout ?? '').trim() : null;
}

/** Encerra à força SÓ os processos do teste (pacote e perfil) — limpeza no fim, nunca outro processo. */
export function killOurs(folders: readonly string[], profiles: readonly string[]): void {
  const procs = listProcs();
  const pids = new Set<number>();
  for (const f of folders) for (const p of packageNodes(f, procs)) pids.add(p.pid);
  for (const l of profiles) for (const p of profileEdges(l, procs)) pids.add(p.pid);
  for (const pid of pids) spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
}

/** Espera `cond` virar verdade (ou o prazo); devolve o tempo gasto (ms) ou `null`. */
export async function waitUntil(
  cond: () => boolean | Promise<boolean>,
  ms: number,
  step = 100,
): Promise<number | null> {
  const t0 = performance.now();
  for (;;) {
    if (await cond()) return performance.now() - t0;
    if (performance.now() - t0 > ms) return null;
    await new Promise((d) => setTimeout(d, step));
  }
}

/** O processo ainda existe? (`kill(pid, 0)`: só pergunta — barato o bastante para medir o fechamento a cada 50 ms) */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Todos os PIDs já terminaram? */
export function allGone(pids: readonly number[]): boolean {
  return pids.every((p) => !alive(p));
}
