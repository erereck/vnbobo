/**
 * Ponto comum das duas entradas do lançador (`vnbobo.ts` no repositório; `portable.ts` no pacote
 * portátil): lê as opções da linha de comando, sobe o servidor (`server.ts`), abre o Edge em modo
 * aplicativo e explica, em pt-BR e sem jargão, que a janela do console é o VNbobo rodando.
 *
 * F8.02 (PE13): `--abrir <id>` abre direto um projeto da pasta de projetos (que pode ficar FORA do repositório,
 * com `--projects <pasta>`); com `--medir`, abre no Edge SEM JANELA, imprime o relatório de abertura do editor (ok,
 * erros, integridade, tempos) e sai — código de saída 0 só quando abriu sem erro de leitura nem de integridade.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { EditorRoute } from '../dev/project-server.ts';
import { findEdge, openAppWindow, parseLauncherArgs, startLauncher, type RunningLauncher } from './server.ts';

export interface LauncherDefaults {
  dist: string;
  projectsDir: string;
  examplesDir?: string;
  cacheDir?: string;
  repoRoot?: string;
  playerDist?: string;
  routes?: EditorRoute[];
  routeFiles?: boolean;
  /** W18 (VER-03): ver `LauncherOptions.stampExtra` e `strictReuse`. */
  stampExtra?: string;
  strictReuse?: boolean;
  /**
   * W19 (rename): a pasta de projetos de ANTES (`Documentos\Novelo`) quando ela TEM jogos e a usada é outra
   * (`chooseProjectsDir`). Vale só sem `--projects`: a janela preta avisa e a tela Abrir lista os jogos de lá como "não
   * aparecem aqui — mova" (`ProjectServerOptions.legacyLocal`).
   */
  legacyProjectsDir?: string;
}

export async function runLauncher(
  defaults: LauncherDefaults,
  argv: readonly string[],
): Promise<RunningLauncher & { measured?: OpenMeasure }> {
  const t0 = performance.now();
  const { request, rest } = splitOpenArgs(argv);
  const args = parseLauncherArgs(rest);
  if (request?.measure) return measureLauncher(defaults, args, request);
  const projectsDir = args.projects ?? defaults.projectsDir;
  const examplesDir = args.examples ?? defaults.examplesDir;
  const cacheDir = args.cache ?? defaults.cacheDir;
  const legacyProjectsDir = args.projects === undefined ? defaults.legacyProjectsDir : undefined;
  const running = await startLauncher({
    dist: args.dist ?? defaults.dist,
    projectsDir,
    ...(examplesDir ? { examplesDir } : {}),
    ...(cacheDir ? { cacheDir } : {}),
    ...(defaults.repoRoot ? { repoRoot: defaults.repoRoot } : {}),
    ...(defaults.playerDist ? { playerDist: defaults.playerDist } : {}),
    ...(defaults.routes ? { routes: defaults.routes } : {}),
    ...(defaults.routeFiles ? { routeFiles: true } : {}),
    ...(args.port !== undefined ? { port: args.port } : {}),
    ...(defaults.stampExtra ? { stampExtra: defaults.stampExtra } : {}),
    ...(defaults.strictReuse ? { strictReuse: true } : {}),
    ...(legacyProjectsDir ? { legacyProjectsDir } : {}),
  });
  const ms = Math.round(performance.now() - t0);
  if (running.otherVersion) {
    // W18 (VER-03): a janela preta ANTIGA continua aberta com o servidor de antes da atualização
    console.log('');
    console.log(
      `  Já há um VNbobo de OUTRA versão aberto em ${running.url}: a janela preta antiga (de antes de atualizar).`,
    );
    console.log('  Salve o que estiver aberto nele, feche aquela janela preta e abra o VNbobo de novo.');
    console.log('  (Abrir o editor novo no VNbobo antigo esconderia recursos novos e poderia recusar o Salvar.)');
    console.log('');
    process.exitCode = 1;
    return running;
  }
  if (running.reused) {
    console.log(`O VNbobo já estava aberto: abrindo outra janela (${running.url}).`);
  } else {
    console.log('');
    console.log('  VNbobo — editor');
    console.log(`  Endereço: ${running.url}   (pronto em ${ms} ms)`);
    console.log(`  Projetos: ${projectsDir}`);
    if (legacyProjectsDir) {
      // W19 (rename): as duas pastas têm jogos — os da antiga não aparecem na tela Abrir (que diz quais mover)
      console.log(`  Também há jogos em ${legacyProjectsDir} (a pasta de quando o VNbobo se chamava Novelo).`);
      console.log('  Eles não aparecem no editor: mova as pastas deles para a pasta de Projetos acima.');
    }
    console.log('');
    console.log('  Esta janela é o VNbobo funcionando. Feche-a só depois de salvar e fechar o editor.');
    console.log('');
  }
  if (args.open) openAppWindow(request ? projectUrl(running.url, request.id) : running.url);
  return running;
}

// ---------------------------------------------------------------------------------------------------------------
// F8.02 (PE13): abrir um projeto direto e medir a abertura. Nada é gravado no projeto nem no repositório: o perfil
// do Edge vai para a pasta temporária e é apagado no fim; o servidor usa uma porta livre própria.
// ---------------------------------------------------------------------------------------------------------------

/** O pedido de abertura direta da linha de comando. */
export interface OpenRequest {
  /** Pasta do projeto dentro da pasta de projetos (`<projects>/<id>/project.json`). */
  id: string;
  /** Abrir sem janela, imprimir o relatório e sair. */
  measure: boolean;
  /** Relatório em JSON (uma linha) em vez do texto em pt-BR. */
  json: boolean;
  /** Prazo da medida (padrão 120 s). */
  timeoutMs: number;
}

/** Mesma regra do `?project=local/<id>` do editor (`main.tsx#initialFromUrl`). */
const PROJECT_ID = /^[a-z0-9][a-z0-9_-]*$/;
export const MEASURE_TIMEOUT_MS = 120_000;

/** Separa `--abrir`/`--medir`/`--json`/`--prazo` das opções do servidor (`parseLauncherArgs` recusa as desconhecidas). */
export function splitOpenArgs(argv: readonly string[]): { request: OpenRequest | null; rest: string[] } {
  const rest: string[] = [];
  let id: string | undefined;
  let measure = false;
  let json = false;
  let timeoutMs = MEASURE_TIMEOUT_MS;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`Falta o valor de ${a}`);
      return v;
    };
    if (a === '--abrir') id = next();
    else if (a === '--medir') measure = true;
    else if (a === '--json') json = true;
    else if (a === '--prazo') {
      const s = Number(next());
      if (!(Number.isFinite(s) && s > 0)) throw new Error('--prazo inválido (segundos > 0)');
      timeoutMs = Math.round(s * 1000);
    } else rest.push(a);
  }
  if (id === undefined) {
    if (measure || json) throw new Error('--medir e --json precisam de --abrir <id>');
    return { request: null, rest };
  }
  if (!PROJECT_ID.test(id))
    throw new Error(`--abrir: "${id}" não é o nome de uma pasta de projeto (letras minúsculas, números, - e _)`);
  if (json && !measure) throw new Error('--json só vale com --medir');
  return { request: { id, measure, json, timeoutMs }, rest };
}

/** Endereço do editor já abrindo o projeto. */
export function projectUrl(base: string, id: string): string {
  return new URL(`?project=local/${id}`, base).href;
}

/** O que o editor deixa em `__vnboboEditor.opened` (o `OpenReport` de `io/open.ts`; só os campos lidos aqui). */
export interface OpenedReport {
  ok: boolean;
  cancelled: boolean;
  errors: string[];
  integrity: { errors: number; warnings: number };
  ms: { project: number; sections: number; integrity: number };
  failed?: string[];
  repaired?: string[];
  readOnly?: boolean;
  [k: string]: unknown;
}

export interface OpenMeasure {
  id: string;
  /** Abriu sem erro de leitura e sem erro de integridade. */
  ok: boolean;
  /** Do início da navegação até o relatório existir (carregar o editor + ler e conferir o projeto), em ms. */
  startMs: number | null;
  report: OpenedReport | null;
  /** Falha da própria medida (sem Edge, prazo estourado, projeto inexistente…). */
  error?: string;
}

/**
 * Script injetado antes de qualquer outro na página: marca o instante (`performance.now()`, cuja origem é o início
 * da navegação) em que o editor PUBLICA o relatório (`hook.opened = report` em `main.tsx`) — sem o atraso da sondagem.
 */
export const OPENED_PROBE = `(() => {
  let hook;
  const mark = (h) => {
    let v = h.opened ?? null;
    Object.defineProperty(h, 'opened', {
      configurable: true,
      enumerable: true,
      get: () => v,
      set: (x) => { v = x; if (x && !window.__vnboboOpenedAt) window.__vnboboOpenedAt = performance.now(); },
    });
  };
  Object.defineProperty(window, '__vnboboEditor', {
    configurable: true,
    get: () => hook,
    set: (h) => { hook = h; if (h && typeof h === 'object') mark(h); },
  });
})();`;

/** Lê o relatório (e o instante) da página; `null` = ainda não. */
const READ_OPENED = `(() => {
  const h = window.__vnboboEditor;
  if (!h || !h.opened) return null;
  return JSON.stringify({ at: window.__vnboboOpenedAt ?? performance.now(), report: h.opened });
})()`;

interface Cdp {
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>;
  close(): void;
}

/** Cliente mínimo do protocolo de depuração do Edge (o WebSocket do Node, sem dependência). */
async function connectCdp(url: string): Promise<Cdp> {
  const ws = new WebSocket(url);
  const pending = new Map<number, { ok: (v: Record<string, unknown>) => void; fail: (e: Error) => void }>();
  let seq = 0;
  await new Promise<void>((ok, fail) => {
    ws.addEventListener('open', () => ok(), { once: true });
    ws.addEventListener('error', () => fail(new Error('não foi possível falar com o Edge')), { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as {
      id?: number;
      result?: Record<string, unknown>;
      error?: { message: string };
    };
    if (msg.id === undefined) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.fail(new Error(msg.error.message));
    else p.ok(msg.result ?? {});
  });
  ws.addEventListener('close', () => {
    for (const p of pending.values()) p.fail(new Error('o Edge fechou a conexão'));
    pending.clear();
  });
  return {
    send: (method, params = {}, sessionId) =>
      new Promise((ok, fail) => {
        const id = ++seq;
        pending.set(id, { ok, fail });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
    close: () => ws.close(),
  };
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** `p`, ou `null` depois de `ms` (o relógio é desligado quando `p` chega primeiro). */
function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** Encerra o Edge que esta medida abriu E os processos filhos dele (no Windows, a árvore inteira). */
function killTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 30_000,
    });
  } else child.kill('SIGKILL');
}

/**
 * Encerra os processos do Edge (navegador, auxiliares e o de relatório de falhas) que usam ESTE perfil temporário — o
 * nome dele é aleatório, então nenhum outro Edge é tocado. No Windows o Edge sem janela às vezes se relança (o processo
 * que o Node abriu já saiu) ou deixa o processo de falhas vivo segurando o perfil.
 */
function killProfileProcesses(profile: string): void {
  if (process.platform !== 'win32') return;
  const name = basename(profile).replace(/[^A-Za-z0-9_-]/g, '');
  if (!name) return;
  const script = `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${name}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: 'ignore',
    windowsHide: true,
    timeout: 30_000,
  });
}

/**
 * Abre `url` no Edge sem janela (perfil temporário, porta de depuração escolhida pelo Edge) e espera o relatório de
 * abertura. Encerra só o Edge que ela mesma abriu e apaga o perfil.
 */
export async function measureOpenInEdge(
  url: string,
  timeoutMs = MEASURE_TIMEOUT_MS,
  edge: string | null = findEdge(),
): Promise<{ startMs: number; report: OpenedReport }> {
  if (!edge) throw new Error('Microsoft Edge não encontrado (a medida usa o Edge instalado, sem janela).');
  const profile = mkdtempSync(join(tmpdir(), 'vnbobo-medir-'));
  const child = spawn(
    edge,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      // sem o processo de relatório de falhas (ele sobrevive ao Edge e segura o perfil) nem tarefas de fundo
      '--disable-crash-reporter',
      '--disable-breakpad',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--no-service-autorun',
      '--window-size=1366,768',
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  );
  let exited = false;
  // o processo aberto saiu com ERRO (ou nem abriu)? Saída 0 logo no começo é o Edge 156+ se reabrindo noutro processo
  // (o mesmo perfil; o `DevToolsActivePort` aparece depois) — plantão, 29/10/2026: antes isso virava "o Edge fechou
  // antes de abrir a página" e o `launcher-medir` falhava em toda máquina com esse Edge
  let failed = false;
  const exit = new Promise<void>((done) => {
    child.once('exit', (code) => {
      exited = true;
      if (code !== 0) failed = true;
      done();
    });
    child.once('error', () => {
      exited = true;
      failed = true;
      done();
    });
  });
  let cdp: Cdp | null = null;
  const deadline = Date.now() + timeoutMs;
  try {
    // o Edge escreve a porta e o caminho do navegador em `DevToolsActivePort`, no perfil
    const portFile = join(profile, 'DevToolsActivePort');
    let endpoint: string | null = null;
    while (!endpoint) {
      if (failed) throw new Error('o Edge fechou antes de abrir a página');
      if (Date.now() > deadline) throw new Error('o Edge não respondeu no prazo');
      if (existsSync(portFile)) {
        let text = '';
        try {
          text = readFileSync(portFile, 'utf8');
        } catch {
          // o Edge ainda está escrevendo o arquivo (EBUSY no Windows): tenta de novo
        }
        const [port, path] = text.split(/\r?\n/);
        if (port && path) endpoint = `ws://127.0.0.1:${port}${path}`;
      }
      if (!endpoint) await pause(50);
    }
    // cada pergunta ao Edge respeita o prazo (numa máquina ocupada a página pode demorar a responder)
    const late = (): Error => new Error(`o editor não terminou de abrir o projeto em ${timeoutMs / 1000} s`);
    const ask = async (method: string, params?: Record<string, unknown>, sessionId?: string) => {
      const r = await within(cdp!.send(method, params, sessionId), Math.max(0, deadline - Date.now()));
      if (!r) throw late();
      return r;
    };
    cdp = await connectCdp(endpoint);
    const { targetId } = (await ask('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
    const { sessionId } = (await ask('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
    await ask('Page.enable', {}, sessionId);
    await ask('Page.addScriptToEvaluateOnNewDocument', { source: OPENED_PROBE }, sessionId);
    await ask('Page.navigate', { url }, sessionId);
    for (;;) {
      if (Date.now() > deadline) throw late();
      const r = (await ask('Runtime.evaluate', { expression: READ_OPENED, returnByValue: true }, sessionId).catch(
        () => null,
      )) as { result?: { value?: unknown } } | null;
      const v = r?.result?.value;
      if (typeof v === 'string') {
        const parsed = JSON.parse(v) as { at: number; report: OpenedReport };
        return { startMs: Math.round(parsed.at), report: parsed.report };
      }
      await pause(100);
    }
  } finally {
    if (cdp) {
      await within(
        cdp.send('Browser.close').catch(() => undefined),
        3000,
      );
      cdp.close();
      await within(exit, 2000);
    }
    if (!exited) killTree(child);
    killProfileProcesses(profile);
    await within(exit, 3000);
    // o Edge sem janela nem sempre sai com o Browser.close (Windows): encerrado à força; o sistema solta os arquivos
    // do perfil alguns segundos depois
    for (let i = 0; i < 60; i++) {
      // até ~30 s: numa máquina ocupada o Windows demora a soltar os arquivos
      try {
        rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await pause(500);
      }
    }
  }
}

/** O relatório de abertura em pt-BR (uma linha por assunto). */
export function formatOpenMeasure(m: OpenMeasure): string {
  const lines = [`Abertura de "${m.id}": ${m.ok ? 'OK' : 'FALHOU'}`];
  if (m.error) lines.push(`  Erro da medida: ${m.error}`);
  if (m.startMs !== null) lines.push(`  Partida (da navegação até o relatório): ${m.startMs} ms`);
  const r = m.report;
  if (r) {
    const ms = (n: number): number => Math.round(n);
    lines.push(
      `  Tempos do editor: projeto ${ms(r.ms.project)} ms, seções ${ms(r.ms.sections)} ms, integridade ${ms(r.ms.integrity)} ms`,
    );
    lines.push(`  Integridade: ${r.integrity.errors} erro(s), ${r.integrity.warnings} aviso(s)`);
    lines.push(`  Erros de leitura: ${r.errors.length ? r.errors.length : 'nenhum'}`);
    for (const e of r.errors.slice(0, 10)) lines.push(`    - ${e}`);
    if (r.errors.length > 10) lines.push(`    … e mais ${r.errors.length - 10}`);
    if (r.repaired?.length) lines.push(`  Seções reconciliadas com o project.json: ${r.repaired.length}`);
    if (r.readOnly) lines.push('  Abriu SOMENTE LEITURA');
  }
  return lines.join('\n');
}

/** `--abrir <id> --medir`: sobe o servidor numa porta livre própria, mede no Edge sem janela e fecha tudo. */
async function measureLauncher(
  defaults: LauncherDefaults,
  args: ReturnType<typeof parseLauncherArgs>,
  request: OpenRequest,
): Promise<RunningLauncher & { measured: OpenMeasure }> {
  const projectsDir = args.projects ?? defaults.projectsDir;
  const say = (m: OpenMeasure): void => {
    console.log(request.json ? JSON.stringify(m) : formatOpenMeasure(m));
    process.exitCode = m.ok ? 0 : 1;
  };
  const projectFile = join(projectsDir, request.id, 'project.json');
  if (!existsSync(projectFile)) {
    const measured: OpenMeasure = {
      id: request.id,
      ok: false,
      startMs: null,
      report: null,
      error: `não há ${projectFile}`,
    };
    say(measured);
    return { url: '', port: 0, reused: false, close: async () => undefined, measured };
  }
  const cacheDir = args.cache ?? defaults.cacheDir;
  const running = await startLauncher({
    dist: args.dist ?? defaults.dist,
    projectsDir,
    ...(cacheDir ? { cacheDir } : {}),
    ...(defaults.repoRoot ? { repoRoot: defaults.repoRoot } : {}),
    ...(defaults.routes ? { routes: defaults.routes } : {}),
    ...(defaults.routeFiles ? { routeFiles: true } : {}),
    // porta própria (0 = qualquer livre): nunca reaproveita um VNbobo aberto (com o diário e as travas dele)
    port: args.port ?? 0,
    log: request.json ? () => undefined : (m) => console.log(m),
  });
  let measured: OpenMeasure;
  try {
    if (running.reused) throw new Error(`a porta ${running.port} já tem um VNbobo aberto (use outra --port)`);
    const { startMs, report } = await measureOpenInEdge(projectUrl(running.url, request.id), request.timeoutMs);
    measured = {
      id: request.id,
      ok: report.ok && !report.cancelled && report.integrity.errors === 0,
      startMs,
      report,
    };
  } catch (e) {
    measured = { id: request.id, ok: false, startMs: null, report: null, error: (e as Error).message };
  } finally {
    await running.close();
  }
  say(measured);
  return { ...running, measured };
}
