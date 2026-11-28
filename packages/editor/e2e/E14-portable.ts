/**
 * Roteiro do E14 — PACOTE PORTÁTIL (PLANO_F4 pergunta 7, padrão (a); EDITOR §0) como o amigo do JANTAR o recebe: o
 * `.zip` gerado por `launcher/package.ts`, descompactado numa pasta temporária FORA do repositório, o servidor do
 * PRÓPRIO pacote (`node\node.exe app\server.mjs`, o que o `VNbobo.cmd` roda) com um PATH SEM o Node do sistema (como
 * num PC sem Node — conferido: `where node` com esse PATH não acha nada), e no Edge:
 *
 * 1. a 1ª abertura (servidor + editor na tela) < 30 s, sem instrução de terminal na tela;
 * 2. Arquivo › Novo › Novela visual → o projeto em `Documentos\VNbobo` (fora do pacote);
 * 3. a 1ª fala na aba Fala + uma Nova Fala (Enter) + Ctrl+B → gravado na pasta do projeto; 3'. uma imagem no Fim
 *    (Inserir › Imagens, o PNG sintético da fixture do formato) + Ctrl+B — para o Publicar ter o que converter;
 * 4. Arquivo › Publicar no pacote → "Testar no navegador" → o SITE jogado no Android emulado 800 × 360 com toque
 *    (Toque para jogar → Novo jogo → abertura → as falas digitadas aparecem) — e o cache do Publicar no `--cache` do
 *    lançador, sem tocar no `%LOCALAPPDATA%\VNbobo\cache` da máquina;
 * 5. 0 erros de console/HTTP (fora os arquivos OPCIONAIS).
 *
 * Fica MANUAL (`docs/TESTE_COM_PESSOAS.md`): o duplo clique no `VNbobo.cmd` abrindo o Edge em modo aplicativo num
 * PC de verdade sem Node, e a pessoa sem terminal.
 *
 * Uso: `node packages/editor/e2e/E14-portable.ts [--headed] [--zip <arquivo.zip existente>] [--keep-zip <onde guardar>]
 * [--run <n>]`.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import type { Page } from 'playwright-core';
import { buildPortable } from '../launcher/package.ts';
import {
  E14_OUT,
  machineLoad,
  OPTIONAL_404,
  openSite,
  Report,
  ribbonTab,
  st,
  startNewGame,
  visible,
  waitSaved,
} from './E14-lib.ts';
import { FOREGROUND_ARGS, launchEdge, REPO_ROOT, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const zipArg = args.indexOf('--zip') >= 0 ? args[args.indexOf('--zip') + 1] : undefined;
/** Onde guardar o zip gerado (o `run-all.ts` reaproveita nas rodadas seguintes); padrão: a pasta de teste. */
const keepZip = args.indexOf('--keep-zip') >= 0 ? args[args.indexOf('--keep-zip') + 1] : undefined;
const RUN = args.indexOf('--run') >= 0 ? (args[args.indexOf('--run') + 1] ?? '1') : '1';
const NAME = `portable-${RUN}`;
const report = new Report(NAME);
const mb = (b: number): string => `${(b / 1024 / 1024).toFixed(1)} MB`;
const work = mkdtempSync(join(tmpdir(), 'vnbobo-e14-portatil-'));
const outside = !resolve(work).toLowerCase().startsWith(resolve(REPO_ROOT).toLowerCase());
/** O cache da MÁQUINA (o padrão do lançador sem `--cache`): o roteiro, com `--cache`, não pode tocar nele. */
const machineCache = process.env['LOCALAPPDATA'] ? join(process.env['LOCALAPPDATA'], 'VNbobo', 'cache') : null;
/** Arquivos e a modificação mais recente de uma pasta (recursivo); `null` se não existe. */
function snapshot(dir: string | null): { files: number; newest: number } | null {
  if (!dir || !existsSync(dir)) return null;
  let files = 0;
  let newest = statSync(dir).mtimeMs;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const m = statSync(p).mtimeMs;
      if (m > newest) newest = m;
      if (e.isDirectory()) walk(p);
      else files++;
    }
  };
  walk(dir);
  return { files, newest };
}

let server: ReturnType<typeof spawn> | null = null;
let current: Page | null = null;
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  report.set('loadBefore', await machineLoad());
  report.check(outside, `pasta de teste FORA do repositório: ${work}`);

  // o pacote
  let zip = zipArg;
  if (!zip) {
    const built = await buildPortable({ out: keepZip ?? join(work, 'VNbobo-portatil.zip'), log: () => undefined });
    zip = built.zip;
    report.set('package', { ms: Math.round(built.ms), parts: built.parts, files: built.files });
  }
  const zipBytes = statSync(zip).size;
  report.set('zipBytes', zipBytes);
  const t0 = performance.now();
  const files = unzipSync(new Uint8Array(readFileSync(zip)));
  const dest = join(work, 'Descompactado');
  for (const [rel, data] of Object.entries(files)) {
    if (rel.endsWith('/')) continue;
    const p = join(dest, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, data);
  }
  const root = join(dest, 'VNbobo');
  report.check(
    existsSync(join(root, 'VNbobo.cmd')) &&
      existsSync(join(root, 'node', 'node.exe')) &&
      existsSync(join(root, 'app', 'server.mjs')),
    `zip de ${mb(zipBytes)} descompactado (${Object.keys(files).length} arquivos, ${Math.round(performance.now() - t0)} ms)`,
  );
  const leaksLocal = Object.keys(files).filter((f) => /(^|\/)local\//.test(f));
  report.check(leaksLocal.length === 0, 'nada de local/ dentro do pacote', leaksLocal.slice(0, 5));

  // PATH sem o Node do sistema
  const sysRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH' && !k.toUpperCase().startsWith('NODE')),
  );
  env['PATH'] = `${sysRoot}\\System32;${sysRoot}`;
  const where = spawnSync(`${sysRoot}\\System32\\where.exe`, ['node'], { env, encoding: 'utf8' });
  report.check(where.status !== 0, 'sem Node no PATH do teste (`where node` não acha nada)', {
    status: where.status,
    out: where.stdout?.trim(),
  });
  const projects = join(work, 'Documentos', 'VNbobo');
  const machineBefore = snapshot(machineCache);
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

  // 1. a 1ª abertura
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  current = page;
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(url);
  await page.getByTestId('start-screen').waitFor({ timeout: 30_000 });
  const firstOpenMs = Math.round(performance.now() - tStart);
  const hints = await page.getByText(/npm run|vnbobo import|terminal|node /i).count();
  report.check(
    firstOpenMs < 30_000 && hints === 0,
    `1: 1ª abertura em ${firstOpenMs} ms (meta < 30 s), sem instrução de terminal`,
  );

  // 2. novo projeto
  await page.getByTestId('backstage-new').click();
  await page.getByTestId('template-novela-visual').click();
  await page.getByLabel('Nome do jogo').fill('Jogo Portátil');
  const tNew = performance.now();
  await page.getByTestId('create-project').click();
  const opened = await waitOpened(page);
  const id = await st<string>(page, '(s) => s.doc.project.id');
  const dir = join(projects, id);
  report.check(
    opened.ok && existsSync(join(dir, 'project.json')) && !resolve(dir).startsWith(resolve(root)),
    `2: Novo › Novela visual em ${Math.round(performance.now() - tNew)} ms → ${relative(work, dir)} (fora do pacote)`,
  );

  // 3. falas + Ctrl+B
  await page.locator('[data-testid="thumbnails"] [data-slide="cap1.s2"]').first().click();
  await page.getByRole('tab', { name: 'Fala' }).click();
  await page.getByTestId('speech-text').click();
  await page.keyboard.press('Control+t');
  await page.keyboard.type('Primeira fala feita no pacote portátil.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+2');
  await page.keyboard.type('E a segunda, do Beto.');
  await page.waitForTimeout(700);
  await page.keyboard.press('Control+b');
  const saved = await waitSaved(page);
  const disk = readdirSync(join(dir, 'chapters', 'cap1'))
    .map((f) => readFileSync(join(dir, 'chapters', 'cap1', f), 'utf8'))
    .join('\n');
  report.check(
    saved && disk.includes('Primeira fala feita no pacote portátil.') && disk.includes('E a segunda, do Beto.'),
    '3: duas falas (Enter + Ctrl+2) e Ctrl+B → gravadas na pasta do projeto',
  );

  // 3'. uma IMAGEM no Fim (Inserir › Imagens; o PNG sintético da fixture do formato) + Ctrl+B: o modelo não tem
  // imagem nenhuma, e sem imagem o Publicar não converte nada — o cache (abaixo, 4') nem seria usado
  await page.locator('[data-testid="thumbnails"] [data-slide="cap1.s5"]').first().click();
  await ribbonTab(page, 'Inserir');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    visible(page, '[data-command="insert.image"]').click(),
  ]);
  await chooser.setFiles(
    join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal', 'assets', 'b0bddbff73a4d537.png'),
  );
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __vnboboEditor: {
            store: { getState(): { doc: { slides: Record<string, { objects: { kind: string }[] }> } } };
          };
        }
      ).__vnboboEditor.store
        .getState()
        .doc.slides['cap1.s5']!.objects.some((o) => o.kind === 'image'),
    null,
    { timeout: 30_000 },
  );
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+b');
  const imageSaved =
    (await waitSaved(page)) && existsSync(join(dir, 'assets')) && readdirSync(join(dir, 'assets')).length > 0;
  report.check(imageSaved, "3': Inserir › Imagens no Fim + Ctrl+B → a imagem na pasta do projeto");

  // 4. publicar no pacote e jogar o site
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByTestId('backstage-publish').click();
  const dialog = page.locator('[data-testid="publish-dialog"]');
  await dialog.waitFor({ timeout: 30_000 });
  const tPub = performance.now();
  let pub: Record<string, unknown> = {};
  for (;;) {
    pub = await st<Record<string, unknown>>(page, '(s) => JSON.parse(JSON.stringify(s.view.ext["publish"] ?? {}))');
    if (pub['phase'] === 'done' || pub['phase'] === 'refused' || pub['phase'] === 'failed') break;
    if (performance.now() - tPub > 300_000) break;
    await page.waitForTimeout(200);
  }
  const pubMs = Math.round(performance.now() - tPub);
  const result = pub['result'] as { outDir: string; files: unknown[]; bytes: number } | undefined;
  await page.screenshot({ path: join(E14_OUT, `${NAME}-publicar.png`) });
  report.set('publish', {
    phase: pub['phase'],
    ms: pubMs,
    files: result?.files.length,
    bytes: result?.bytes,
    outDir: result?.outDir,
  });
  report.check(
    pub['phase'] === 'done' && !!result && existsSync(join(result.outDir, 'index.html')),
    `4: Arquivo › Publicar NO PACOTE: ${String(pub['phase'])} em ${pubMs} ms${result ? ` (${result.files.length} arquivos, ${mb(result.bytes)})` : ''}`,
    pub['refusal'] ?? pub['message'] ?? null,
  );
  if (pub['phase'] === 'done') {
    const [tab] = await Promise.all([
      page.context().waitForEvent('page'),
      dialog.locator('[data-testid="publish-test"]').click(),
    ]);
    await tab.waitForLoadState();
    const siteUrl = tab.url();
    await tab.close();
    const phone = await openSite(browser, siteUrl, true);
    await startNewGame(phone);
    const atStart = await phone.until('cap1.s1');
    let atLine = false;
    for (let i = 0; i < 4 && !atLine; i++) {
      await phone.tapStage();
      atLine = await phone.until('cap1.s2', 2_500);
    }
    await phone.page.waitForTimeout(300);
    await phone.tapStage(); // completa o typewriter
    await phone.page.waitForTimeout(300);
    const text = await phone.page.evaluate(() => document.querySelector('.nv-slide')?.textContent ?? '');
    await phone.page.screenshot({ path: join(E14_OUT, `${NAME}-site-android.png`) });
    const errs = await phone.errors();
    // 4'. o Publicar usou o `--cache` do lançador (antes: a pasta da máquina — verificador da W7)
    const machineAfter = snapshot(machineCache);
    // (o build guarda as imagens prontas em `<cache>/assets`; a cópia de trabalho `<cache>/editor/publish` só existe
    // quando há link quebrado a tirar ou assets em outra pasta)
    const own = snapshot(join(work, 'cache'));
    const ownAssets = snapshot(join(work, 'cache', 'assets'));
    const ownCache = (ownAssets?.files ?? 0) > 0;
    report.set('cache', { machineCache, machineBefore, machineAfter, own, ownAssets });
    report.check(
      ownCache && JSON.stringify(machineBefore) === JSON.stringify(machineAfter),
      `4': o Publicar do pacote guardou o cache no --cache do lançador e não tocou em ${machineCache ?? '(sem LOCALAPPDATA)'}`,
      { machineBefore, machineAfter, own, ownAssets },
    );
    report.check(
      atStart &&
        atLine &&
        text.includes('Primeira fala feita no pacote portátil.') &&
        errs.length === 0 &&
        phone.problems.length === 0,
      `4: o site publicado pelo pacote no Android emulado 800 × 360 (toque): Novo jogo → abertura → a fala digitada (${siteUrl})`,
      { atStart, atLine, text: text.slice(0, 100), errs, problems: phone.problems },
    );
    await phone.close();
  }
  const problems = seen.filter((p) => !OPTIONAL_404.test(p));
  report.check(problems.length === 0, '5: 0 erros de console/HTTP no editor do pacote', problems.slice(0, 8));
  report.set('firstOpenMs', firstOpenMs);
  await ctx.close();
} catch (err) {
  await current?.screenshot({ path: join(E14_OUT, `${NAME}-falha.png`) }).catch(() => undefined);
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  server?.kill();
  await new Promise((r) => setTimeout(r, 400));
  rmSync(work, { recursive: true, force: true });
}
const res = report.write();
console.log(`\nE14 pacote portátil (${NAME}): ${res.passed}/${res.total} — ${res.path}`);
process.exit(res.ok ? 0 : 1);
