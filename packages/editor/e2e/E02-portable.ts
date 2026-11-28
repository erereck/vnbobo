/**
 * Cenário do E02 — PACOTE PORTÁTIL (pergunta 7 do PLANO_F4, padrão (a); `launcher/package.ts`) no
 * MICROSOFT EDGE: gera o `.zip`, descompacta numa pasta nova, sobe o `node\node.exe app\server.mjs`
 * do PRÓPRIO pacote com um PATH SEM o Node do sistema (como num PC sem Node), abre o editor, cria um
 * projeto pelo "Novo" (Novela visual), escreve e grava com Ctrl+B — medindo a 1ª abertura — e (W6, arquiteto de
 * plantão) PUBLICA pelo Arquivo › Publicar no próprio pacote (o gerador de sites `@vnbobo/cli/site` vai no `server.mjs`).
 *
 * O que fica de fora (registro manual, PLANO_F4 E02): o duplo clique em `VNbobo.cmd` abrindo o Edge
 * em modo aplicativo (`--app=`; aqui o Edge é o do Playwright) e um PC de verdade sem Node.
 *
 * Uso: `node packages/editor/e2e/E02-portable.ts [--headed] [--zip <arquivo.zip existente>]`.
 * Saída: `local/.cache/editor/E02/portable.json`.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';
import { buildPortable } from '../launcher/package.ts';
import { launchEdge, outDirFor, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const zipArg = args.indexOf('--zip') >= 0 ? args[args.indexOf('--zip') + 1] : undefined;
const outDir = outDirFor('E02');
const work = mkdtempSync(join(tmpdir(), 'vnbobo-portatil-e2e-'));
const report: Record<string, unknown> = { date: new Date().toISOString() };
const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures.push(what);
};
const mb = (b: number): string => `${(b / 1024 / 1024).toFixed(1)} MB`;

let server: ReturnType<typeof spawn> | null = null;
const browser = await launchEdge({ headed: HEADED });
try {
  // 1. o pacote
  let zip = zipArg;
  if (!zip) {
    const built = await buildPortable({ out: join(work, 'VNbobo-portatil.zip'), log: () => undefined });
    zip = built.zip;
    report['build'] = { ms: Math.round(built.ms), parts: built.parts, files: built.files };
  }
  const zipBytes = statSync(zip).size;
  report['zipBytes'] = zipBytes;
  check(zipBytes > 0, `zip: ${mb(zipBytes)}`);

  // 2. descompactar numa pasta NOVA
  const t0 = performance.now();
  const files = unzipSync(new Uint8Array(readFileSync(zip)));
  const dest = join(work, 'descompactado');
  for (const [rel, data] of Object.entries(files)) {
    if (rel.endsWith('/')) continue;
    const p = join(dest, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, data);
  }
  const unzipMs = performance.now() - t0;
  const root = join(dest, 'VNbobo');
  check(
    existsSync(join(root, 'VNbobo.cmd')) &&
      existsSync(join(root, 'node', 'node.exe')) &&
      existsSync(join(root, 'app', 'server.mjs')),
    `descompactado (${Object.keys(files).length} arquivos, ${Math.round(unzipMs)} ms): VNbobo.cmd, node\\node.exe, app\\server.mjs`,
  );
  const cmd = readFileSync(join(root, 'VNbobo.cmd'), 'utf8');
  check(/node\\node\.exe/.test(cmd) && /app\\server\.mjs/.test(cmd), 'VNbobo.cmd usa o Node do PRÓPRIO pacote');

  // 3. o servidor do pacote, sem o Node do sistema no PATH (como num PC sem Node)
  const projects = join(work, 'Documentos', 'VNbobo');
  const sysRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  // (no Windows a chave é "Path": tira todas as grafias antes, senão o PATH do sistema continuaria valendo)
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH' && !k.toUpperCase().startsWith('NODE')),
  );
  env['PATH'] = `${sysRoot}\\System32;${sysRoot}`;
  const tStart = performance.now();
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
  let out = '';
  server.stdout?.on('data', (d: Buffer) => (out += d.toString()));
  server.stderr?.on('data', (d: Buffer) => (out += d.toString()));
  const url = await new Promise<string>((done, fail) => {
    const limit = setTimeout(() => fail(new Error(`o servidor não respondeu em 30 s:\n${out}`)), 30_000);
    const tick = setInterval(() => {
      const m = /Endereço: (http:\/\/localhost:\d+\/)/.exec(out);
      if (m) {
        clearInterval(tick);
        clearTimeout(limit);
        done(m[1] as string);
      }
    }, 20);
  });
  const serverMs = performance.now() - tStart;
  check(true, `servidor do pacote pronto em ${Math.round(serverMs)} ms (${url})`);

  // 4. o editor no Edge: 1ª abertura (tela inicial)
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(url);
  await page.getByTestId('start-screen').waitFor({ timeout: 30_000 });
  const firstOpenMs = performance.now() - tStart;
  const terminalHints = await page.getByText(/npm run|vnbobo import|terminal/i).count();
  check(firstOpenMs < 30_000, `1ª abertura (servidor + editor na tela): ${Math.round(firstOpenMs)} ms (meta < 30 s)`);
  check(terminalHints === 0, 'tela inicial sem instruções de terminal');

  // 5. Novo projeto (Novela visual) → escrever → Ctrl+B
  await page.getByTestId('backstage-new').click();
  await page.getByTestId('template-novela-visual').click();
  await page.getByLabel('Nome do jogo').fill('Meu Primeiro Jogo');
  const tNew = performance.now();
  await page.getByTestId('create-project').click();
  const opened = await waitOpened(page);
  const newMs = performance.now() - tNew;
  check(opened.ok && opened.errors.length === 0, `Novo projeto criado e aberto em ${Math.round(newMs)} ms`);
  const dir = join(projects, 'meu-primeiro-jogo');
  check(existsSync(join(dir, 'project.json')), 'o projeto foi criado em Documentos\\VNbobo (fora do pacote)');
  await page.getByLabel('Anotações', { exact: true }).click();
  await page.keyboard.type('primeira anotação');
  await page.waitForTimeout(700);
  await page.keyboard.press('Control+b');
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): { isDirty(): boolean; view: { ext: Record<string, unknown> } } } };
    };
    const s = w.__vnboboEditor.store.getState();
    return !s.isDirty() && !!(s.view.ext['io'] as { savedAt?: number } | undefined)?.savedAt;
  });
  const sections = readFileSync(join(dir, 'chapters', 'cap1', 'abertura.json'), 'utf8');
  check(sections.includes('primeira anotação'), 'Ctrl+B gravou na pasta do projeto');
  await page.screenshot({ path: join(outDir, 'portable-novo-projeto.png') });

  // 6. Arquivo › Publicar NO PACOTE (W6, pedidos 1, 2 e 5 do E13: o gerador de sites vai no server.mjs)
  type PubHook = { __vnboboEditor: { store: { getState(): { view: { ext: Record<string, unknown> } } } } };
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByTestId('backstage-publish').click();
  await page.locator('[data-testid="publish-dialog"]').waitFor({ timeout: 30_000 });
  const tPub = performance.now();
  let pub: Record<string, unknown> = {};
  for (;;) {
    pub = await page.evaluate(
      () =>
        (window as unknown as PubHook).__vnboboEditor.store.getState().view.ext['publish'] as Record<string, unknown>,
    );
    if (pub['phase'] === 'done' || pub['phase'] === 'refused' || pub['phase'] === 'failed') break;
    if (performance.now() - tPub > 300_000) break;
    await page.waitForTimeout(200);
  }
  const pubMs = performance.now() - tPub;
  const result = pub['result'] as { outDir: string; files: { path: string }[]; bytes: number } | null | undefined;
  check(
    pub['phase'] === 'done' && !!result && existsSync(join(result.outDir, 'index.html')),
    `Publicar no pacote portátil: ${String(pub['phase'])} em ${Math.round(pubMs)} ms` +
      (result ? ` — ${result.files.length} arquivos, ${mb(result.bytes)} em ${result.outDir}` : '') +
      (pub['phase'] !== 'done' ? ` (${JSON.stringify(pub['refusal'] ?? pub['message'] ?? null).slice(0, 400)})` : ''),
  );
  report['publish'] = {
    phase: pub['phase'],
    ms: Math.round(pubMs),
    files: result?.files.length ?? null,
    bytes: result?.bytes ?? null,
  };
  await page.screenshot({ path: join(outDir, 'portable-publicar.png') });
  check(problems.length === 0, `0 erros de console/HTTP (${problems.join(' | ')})`);
  report['firstOpen'] = {
    unzipMs: Math.round(unzipMs),
    serverMs: Math.round(serverMs),
    editorVisibleMs: Math.round(firstOpenMs),
    newProjectMs: Math.round(newMs),
  };
  await ctx.close();
} catch (e) {
  failures.push(`erro: ${(e as Error).stack ?? String(e)}`);
  console.error(e);
} finally {
  await browser.close();
  server?.kill();
  await new Promise((r) => setTimeout(r, 300));
  report['failures'] = failures;
  writeFileSync(join(outDir, 'portable.json'), `${JSON.stringify(report, null, 2)}\n`);
  rmSync(work, { recursive: true, force: true });
}
console.log(failures.length ? `\nE02 (portátil): ${failures.length} FALHA(S)` : '\nE02 (portátil): tudo verde');
process.exit(failures.length ? 1 : 0);
