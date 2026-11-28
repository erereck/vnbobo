/**
 * L10 (j) no PACOTE PORTÁTIL (PLANO_F6 L10; F6_DESENHO §D7.3): o pacote montado por `launcher/package.ts` (a mesma
 * pasta que vira o zip), rodando o servidor do PRÓPRIO pacote (`node\node.exe` + `app\server.mjs`, PATH sem Node), com
 * a pasta de projetos FORA do repositório e um projeto SINTÉTICO (a fixture `logic` com o minigame de script trocado
 * pelo molde de UM arquivo do Novo Script):
 *
 * - o Editor de Scripts ABRE (o bloco do CodeMirror vem no pacote) e diz "só erros de sintaxe" (o pacote não leva o
 *   TypeScript nativo) e "scripts de UM arquivo" (nem o empacotador);
 * - um erro de SINTAXE aparece em Problemas (leitor do CodeMirror + `stripTypeScriptTypes` do Node) e some ao corrigir;
 * - Jogar (F5): o minigame de UM arquivo roda (↑ ↓ | Fogo na tela);
 * - Publicar (a rota do Publicar do pacote, pedida pela página como o editor pede): o site sai com
 *   `game/scripts/heli.js` (os tipos tirados) — e a CSP;
 * - 0 erro de console/página/HTTP fora dos esperados.
 *
 * Uso: `node packages/editor/e2e/L10-portable.ts [--headed] [--stage <pasta já montada>]` — resultado em
 * `local/.cache/editor/L10/portable.json`.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { buildPortable } from '../launcher/package.ts';
import { minigameTemplate } from '../src/code/templates.ts';
import { FOREGROUND_ARGS, launchEdge, outDirFor, REPO_ROOT, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const stageArg = args.indexOf('--stage') >= 0 ? args[args.indexOf('--stage') + 1] : undefined;
const outDir = outDirFor('L10');
const work = mkdtempSync(join(tmpdir(), 'vnbobo-l10-portatil-'));
const summary: Record<string, unknown> = {};
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  const d = detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${what}${ok ? '' : d}`);
  if (!ok) problems.push(`${what}${d}`);
  return ok;
};

let server: ChildProcess | null = null;
let serverOut = '';
const browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
let page: Page | null = null;
try {
  let root: string;
  if (stageArg) root = join(resolve(stageArg), 'VNbobo');
  else {
    const stage = join(work, 'montagem');
    const t0 = performance.now();
    const built = await buildPortable({ out: join(work, 'VNbobo-portatil.zip'), stage, log: () => undefined });
    summary['package'] = { ms: Math.round(performance.now() - t0), zipBytes: built.zipBytes, parts: built.parts };
    root = join(stage, 'VNbobo');
  }
  check(existsSync(join(root, 'app', 'server.mjs')), 'pacote montado');
  check(!existsSync(join(root, 'app', 'node_modules', 'typescript')), 'o pacote não leva o TypeScript (só sintaxe)');

  // projeto sintético na pasta de projetos do pacote
  const projects = join(work, 'Documentos', 'VNbobo');
  const dir = join(projects, 'l10p');
  mkdirSync(projects, { recursive: true });
  cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'logic'), dir, { recursive: true });
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { id: string };
  pj.id = 'l10p';
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
  // o minigame de UM arquivo (o molde do Novo Script, com a peça "Jogador" etc. criada pelo "Usar neste slide" — aqui
  // o slide "Minigame" ganha as peças pelo próprio molde: `ctx.find` opcional não basta, então gravamos as peças)
  writeFileSync(join(dir, 'scripts', 'heli.ts'), minigameTemplate('heli'));
  const main = join(dir, 'chapters', 'jogo', 'main.json');
  const sec = JSON.parse(readFileSync(main, 'utf8')) as { slides: { id: string; objects: unknown[] }[] };
  const s7 = sec.slides.find((s) => s.id === 'jogo.s7')!;
  const piece = (n: number, name: string, x: number, y: number, w: number, h: number, color: string) => ({
    id: `jogo.s7/${n}`,
    name,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color },
  });
  s7.objects = [
    piece(1, 'Jogador', 72, 240, 96, 56, '#2B7CD3'),
    piece(2, 'Inimigo', 840, 60, 64, 48, '#C0392B'),
    piece(3, 'Tiro', 840, 20, 28, 10, '#F4B400'),
  ];
  writeFileSync(main, JSON.stringify(sec, null, 2));

  // servidor do pacote, sem Node no PATH
  const sysRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH' && !k.toUpperCase().startsWith('NODE')),
  );
  env['PATH'] = `${sysRoot}\\System32;${sysRoot}`;
  delete env['VITEST'];
  server = spawn(
    join(root, 'node', 'node.exe'),
    [
      join(root, 'app', 'server.mjs'),
      '--no-open',
      '--port',
      '0',
      '--projects',
      projects,
      '--cache',
      join(work, 'cache'),
    ],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  server.stdout?.on('data', (d: Buffer) => (serverOut += d.toString()));
  server.stderr?.on('data', (d: Buffer) => (serverOut += d.toString()));
  const base = await new Promise<string>((done, fail) => {
    const limit = setTimeout(() => fail(new Error(`o servidor do pacote não respondeu:\n${serverOut}`)), 60_000);
    const tick = setInterval(() => {
      const m = /Endereço: (http:\/\/localhost:\d+\/)/.exec(serverOut);
      if (m) {
        clearInterval(tick);
        clearTimeout(limit);
        done(m[1] as string);
      }
    }, 20);
  });

  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  page = await ctx.newPage();
  const seen = watchProblems(page);
  await page.goto(`${base}?project=local/l10p`);
  const opened = await waitOpened(page, 180_000);
  check(opened.ok, 'projeto aberto no editor do pacote', opened.errors);
  // Editor de Scripts: a pergunta de confiança, depois a janela
  await page.keyboard.press('Alt+F11');
  const trust = page.getByRole('alertdialog', { name: 'Este projeto tem scripts' });
  await trust.waitFor({ timeout: 30_000 });
  await trust.getByRole('button', { name: 'Confiar neste projeto' }).click();
  const win = page.getByTestId('code-window');
  await win.waitFor({ timeout: 30_000 });
  await win.locator('.cm-content').waitFor({ timeout: 30_000 });
  check(true, '(j) o Editor de Scripts abre no pacote portátil (CodeMirror no bloco preguiçoso)');
  await win.getByText('só erros de sintaxe (este VNbobo não tem o TypeScript)').waitFor({ timeout: 15_000 });
  check(
    (await win.getByText('scripts de UM arquivo (sem o empacotador)').count()) === 1,
    '(j) o status diz "só sintaxe" e "UM arquivo"',
  );
  // erro de sintaxe: aparece e some
  const text = readFileSync(join(dir, 'scripts', 'heli.ts'), 'utf8');
  const content = win.locator('.cm-content');
  await content.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(text.replace('const DURACAO = 20;', 'const DURACAO = ;'));
  const syn = win.getByTestId('code-problems').getByText(/erro de sintaxe/);
  await syn.first().waitFor({ timeout: 15_000 });
  check(true, '(j) erro de SINTAXE em Problemas');
  await content.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(text.replace('const DURACAO = 20;', 'const DURACAO = 2;'));
  await syn.first().waitFor({ state: 'detached', timeout: 15_000 });
  check(true, '(j) corrigido: o erro some');
  await page.keyboard.press('Control+S');
  await page.waitForFunction(
    () => {
      const w = window as unknown as { __vnboboEditor: { store: { getState(): { isDirty(): boolean } } } };
      return !w.__vnboboEditor.store.getState().isDirty();
    },
    null,
    { timeout: 30_000 },
  );
  check(
    /DURACAO = 2;/.test(readFileSync(join(dir, 'scripts', 'heli.ts'), 'utf8')),
    '(j) Salvar grava o script no disco',
  );
  // Jogar (F5): o minigame de UM arquivo roda no pacote
  await win.getByRole('button', { name: 'Jogar (F5)' }).click();
  await page.getByTestId('preview-controls').getByRole('button', { name: 'Fogo' }).waitFor({ timeout: 20_000 });
  check(true, '(j) Jogar (F5): o minigame de script roda no pacote (↑ ↓ | Fogo)');
  await page.getByTestId('preview-label').getByText(/Fim/).waitFor({ timeout: 20_000 });
  check(true, '(j) vitória por tempo → "Fim"');
  await page.keyboard.press('Escape');
  await page.getByTestId('preview').waitFor({ state: 'detached' });

  // Publicar (a rota do Publicar do pacote, como a janela do Publicar pede)
  const t0 = performance.now();
  const events = await page.evaluate(async () => {
    const r = await fetch('/__vnbobo/publish/local/l10p/build', {
      method: 'POST',
      headers: { 'X-VNbobo-Editor': '1' },
    });
    return (await r.text())
      .split('\n')
      .filter(Boolean)
      .map(
        (l) =>
          JSON.parse(l) as {
            t: string;
            result?: { outDir: string; files: { path: string }[]; notes: string[] };
            refusal?: unknown;
          },
      );
  });
  const done = events.find((e) => e.t === 'done');
  summary['publish'] = {
    ms: Math.round(performance.now() - t0),
    refused: events.find((e) => e.t === 'refused')?.refusal ?? null,
  };
  if (check(!!done?.result, '(j) Publicar no pacote portátil termina', events.at(-1))) {
    const r = done!.result!;
    const has = r.files.some((f) => f.path === 'game/scripts/heli.js');
    check(
      has,
      '(j) o site publicado tem game/scripts/heli.js',
      r.files.map((f) => f.path).filter((p) => /scripts/.test(p)),
    );
    const js = readFileSync(join(r.outDir, 'game', 'scripts', 'heli.js'), 'utf8');
    check(
      !/import type|: number/.test(js) && /ctx\.controls/.test(js),
      '(j) o script publicado sem os tipos (via strip)',
    );
    const html = readFileSync(join(r.outDir, 'index.html'), 'utf8');
    check(/Content-Security-Policy/.test(html), '(j) o site com a CSP');
    summary['site'] = { files: r.files.length, notes: r.notes, heliBytes: js.length };
  }
  const unexpected = seen.filter((p) => !/update\/status/.test(p));
  summary['pageProblems'] = unexpected;
  check(unexpected.length === 0, '0 erro de console/página/HTTP', unexpected);
} catch (e) {
  problems.push(`roteiro parou: ${(e as Error).stack ?? String(e)}`);
  console.log(`FALHOU roteiro parou: ${(e as Error).message}`);
  if (page) await page.screenshot({ path: join(outDir, 'portable-falha.png') }).catch(() => undefined);
} finally {
  summary['problems'] = problems;
  summary['serverOut'] = serverOut.split('\n').slice(-30);
  writeFileSync(join(outDir, 'portable.json'), JSON.stringify(summary, null, 2));
  await browser.close();
  server?.kill();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(
  problems.length ? `\n${problems.length} problema(s) — ver ${join(outDir, 'portable.json')}` : '\nL10-portable VERDE',
);
process.exit(problems.length ? 1 : 0);
