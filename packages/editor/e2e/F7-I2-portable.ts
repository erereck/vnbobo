/**
 * Roteiro da I2 (F7) — IMPORTAR DO POWERPOINT NO PACOTE PORTÁTIL (PLANO_F7 I2 (g)): o pacote montado por
 * `launcher/package.ts` (a mesma pasta que vira o zip), com os GANCHOS pedidos aplicados (pedidos 2–4 no editor
 * empacotado em `app/web`; pedido 1 = `import-route.ts` na entrada do servidor — aqui um `app/server-i2.mjs` gerado
 * EXATAMENTE como o `entrySource()` geraria com a rota na lista), rodando o servidor do PRÓPRIO pacote
 * (`node\node.exe`) com um PATH SEM o Node do sistema e a pasta de projetos fora do repositório:
 *
 * 1. `.pptx` SINTÉTICO: Arquivo › Abrir › Importar do PowerPoint… → Escolher arquivos… → Importar → projeto aberto
 *    "em migração" na pasta de projetos do pacote, `vnbobo verify` sem erro, cliques contados;
 * 2. CÓPIA do JANTAR (skipIf — o caminho do amigo): o mesmo, com o resultado = a CLI;
 * 3. 0 erros de console/HTTP; originais intactos.
 *
 * Uso: `node packages/editor/e2e/F7-I2-portable.ts [--headed] [--stage <pasta já montada>]`. Resultado (privado):
 * `local/.cache/editor/F7-I2/portable-<data>.json`.
 *
 * Dono: I2 (F7).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Locator } from 'playwright-core';
import { build } from 'vite';
import { generatePptx } from '../../importer/test/gen/pptx.ts';
import { loadCatalog } from '../../cli/src/catalog.ts';
import { importGame } from '../../cli/src/commands/import.ts';
import { verifyCommand } from '../../cli/src/commands/verify.ts';
import { vnboboPaths } from '../../cli/src/paths.ts';
import { buildPortable } from '../launcher/package.ts';
import { i2Config } from './F7-I2-build.ts';
import { EDITOR_DIR, FOREGROUND_ARGS, REPO_ROOT, launchEdge, outDirFor, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const stageArg = args.indexOf('--stage') >= 0 ? args[args.indexOf('--stage') + 1] : undefined;
const OUT = outDirFor('F7-I2');
const work = mkdtempSync(join(tmpdir(), 'vnbobo-i2-portatil-'));
const result: Record<string, unknown> = { date: new Date().toISOString() };
const checks: { ok: boolean; what: string }[] = [];
const check = (ok: boolean, what: string): void => {
  checks.push({ ok, what });
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${what}`);
};

/** A entrada do servidor do pacote COM a rota de importação (= `entrySource()` com o pedido 1 aplicado). */
function entryWithImport(): string {
  const imp = (p: string): string => JSON.stringify(pathToFileURL(p).href);
  const routes = ['publish-route.ts', 'preview-route.ts', 'import-route.ts']
    .map((f) => join(EDITOR_DIR, 'dev', f))
    .filter((f) => existsSync(f));
  return [
    `import { runPortable } from ${imp(join(EDITOR_DIR, 'launcher', 'portable.ts'))};`,
    ...routes.map((f, i) => `import { ROUTE as route${i} } from ${imp(f)};`),
    `await runPortable(import.meta.dirname, [${routes.map((_, i) => `route${i}`).join(', ')}]);`,
    '',
  ].join('\n');
}

async function prepareStage(): Promise<string> {
  if (stageArg) return join(resolve(stageArg), 'VNbobo');
  const stage = join(work, 'montagem');
  const t0 = performance.now();
  const built = await buildPortable({ out: join(work, 'VNbobo-portatil.zip'), stage, log: () => undefined });
  result['package'] = { ms: Math.round(built.ms), zipBytes: built.zipBytes, files: built.files };
  const root = join(stage, 'VNbobo');
  // pedidos 2–4: o editor do pacote com os ganchos (mesma configuração do `package.ts`, sem mapas)
  const web = i2Config(join(root, 'app', 'web'));
  await build({ ...web, build: { ...web.build, sourcemap: false } });
  // pedido 1: o servidor do pacote com a rota de importação na lista
  const entry = join(work, 'vnbobo-server-i2-entry.ts');
  writeFileSync(entry, entryWithImport());
  await build({
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
    publicDir: false,
    build: {
      ssr: entry,
      outDir: join(root, 'app'),
      emptyOutDir: false,
      target: 'node24',
      minify: false,
      sourcemap: false,
      rolldownOptions: {
        external: ['sharp', 'vite'],
        output: { format: 'es', entryFileNames: 'server-i2.mjs', chunkFileNames: 'chunks-i2/[name]-[hash].mjs' },
      },
    },
    ssr: { noExternal: true, external: ['sharp', 'vite'], target: 'node' },
  } as Parameters<typeof build>[0]);
  result['stageMs'] = Math.round(performance.now() - t0);
  return root;
}

function sha(p: string): string {
  const st = statSync(p);
  return `${createHash('sha256').update(readFileSync(p)).digest('hex')}|${st.mtimeMs}`;
}

let server: ChildProcess | null = null;
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  const root = await prepareStage();
  check(
    existsSync(join(root, 'app', 'server-i2.mjs')) && existsSync(join(root, 'node', 'node.exe')),
    'pacote montado com a rota de importação',
  );
  const sysRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH' && !k.toUpperCase().startsWith('NODE')),
  );
  env['PATH'] = `${sysRoot}\\System32;${sysRoot}`;
  const where = spawnSync(`${sysRoot}\\System32\\where.exe`, ['node'], { env, encoding: 'utf8' });
  check(where.status !== 0, 'sem Node no PATH do teste (`where node` não acha nada)');
  const projects = join(work, 'Documentos', 'VNbobo');
  server = spawn(
    join(root, 'node', 'node.exe'),
    [
      join(root, 'app', 'server-i2.mjs'),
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
    const limit = setTimeout(() => fail(new Error(`o servidor do pacote não respondeu em 60 s:\n${out}`)), 60_000);
    const tick = setInterval(() => {
      const m = /Endereço: (http:\/\/localhost:\d+\/)/.exec(out);
      if (m) {
        clearInterval(tick);
        clearTimeout(limit);
        done(m[1] as string);
      }
    }, 20);
  });

  const runImport = async (
    file: string,
    title: string,
    chapter: { title: string; code: string } | null,
    id: string,
  ) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      for (const k of ['showDirectoryPicker', 'showOpenFilePicker'])
        Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true });
    });
    const problems = watchProblems(page);
    let clicks = 0;
    const click = async (l: Locator): Promise<void> => {
      clicks++;
      await l.click();
    };
    try {
      await page.goto(url);
      await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
      const t0 = performance.now();
      await click(page.getByTestId('backstage-import'));
      const chooser = page.waitForEvent('filechooser');
      await click(page.getByTestId('import-pick-files'));
      await (await chooser).setFiles(file);
      await page.getByTestId('import-title').fill(title);
      if (chapter) {
        const row = page.getByTestId('import-chapter-0');
        await row.getByLabel('Título do capítulo').fill(chapter.title);
        await row.getByLabel('Código do capítulo').fill(chapter.code);
      }
      await click(page.getByTestId('import-start'));
      await page.waitForFunction(
        (pid) =>
          (
            window as unknown as {
              __vnboboEditor: { store: { getState(): { doc: { project: { id: string } } | null } } };
            }
          ).__vnboboEditor.store.getState().doc?.project.id === pid,
        id,
        { timeout: 600_000 },
      );
      await page.getByTestId('import-report').waitFor({ timeout: 60_000 });
      const ms = Math.round(performance.now() - t0);
      const outcome = await page.evaluate(() => {
        const s = (
          window as unknown as { __vnboboImport: { state(): { outcome: Record<string, unknown> | null } } }
        ).__vnboboImport.state();
        return s.outcome ? { ms: s.outcome['ms'], workerMs: s.outcome['workerMs'], host: s.outcome['host'] } : null;
      });
      return { clicks, ms, outcome, problems };
    } finally {
      await ctx.close();
    }
  };

  // 1. sintético
  const gen = generatePptx({
    slides: 40,
    seed: 21,
    audioEvery: 5,
    audioBytes: 16 * 1024,
    imageSize: { w: 200, h: 150 },
  });
  const synth = join(work, 'Jogo do Amigo.pptx');
  writeFileSync(synth, gen.bytes);
  const r1 = await runImport(synth, 'Jogo do Amigo', null, 'jogo-do-amigo');
  const dir1 = join(projects, 'jogo-do-amigo');
  const out1: string[] = [];
  const code = await verifyCommand(
    'jogo-do-amigo',
    { out: (l) => out1.push(l), err: (l) => out1.push(l) },
    {
      paths: { ...vnboboPaths(REPO_ROOT), projects },
      json: true,
    },
  );
  result['synthetic'] = { ...r1, verifyExit: code };
  check(
    existsSync(join(dir1, 'project.json')) && !resolve(dir1).startsWith(resolve(root)),
    '1: projeto na pasta de projetos do pacote (fora dele)',
  );
  check(r1.clicks <= 6, `1: ${r1.clicks} cliques (meta ≤ 6), ${r1.ms} ms do clique ao projeto aberto`);
  check(code === 0, '1: vnbobo verify sem erro');
  check(
    (JSON.parse(readFileSync(join(dir1, 'editor.json'), 'utf8')) as { state: string }).state === 'migrating',
    '1: "em migração"',
  );
  check(r1.problems.length === 0, `1: 0 erros de console/HTTP (${r1.problems.join(' | ')})`);

  // 2. cópia do JANTAR (o caminho do amigo)
  const catalogPath = join(REPO_ROOT, 'local', 'games.json');
  const game = existsSync(catalogPath) ? loadCatalog(catalogPath)['jantar'] : undefined;
  const src = game?.sources[0];
  if (game && src && existsSync(src.file)) {
    const before = sha(src.file);
    // a cópia numa pasta SÓ dela (a CLI recusa gravar o projeto na pasta de um original — guarda dos originais)
    const copy = join(work, 'original', basename(src.file));
    mkdirSync(join(work, 'original'), { recursive: true });
    copyFileSync(src.file, copy);
    const r2 = await runImport(copy, game.title, { title: src.title ?? 'Capítulo 1', code: src.chapter }, 'jantar');
    const cliRoot = join(work, 'cli');
    mkdirSync(cliRoot, { recursive: true });
    const cat = join(work, 'catalogo.json');
    writeFileSync(cat, JSON.stringify({ jantar: { ...game, sources: [{ ...src, file: copy }] } }));
    await importGame('jantar', { paths: { ...vnboboPaths(REPO_ROOT), catalog: cat, projects: cliRoot } });
    const same = [
      'project.json',
      ...(
        JSON.parse(readFileSync(join(cliRoot, 'jantar', 'project.json'), 'utf8')) as {
          chapters: { sections: { file: string }[] }[];
        }
      ).chapters.flatMap((c) => c.sections.map((s) => s.file)),
    ].every((f) => readFileSync(join(projects, 'jantar', f)).equals(readFileSync(join(cliRoot, 'jantar', f))));
    result['jantar'] = { ...r2, sameAsCli: same };
    check(r2.clicks <= 6, `2: JANTAR (cópia) no pacote em ${r2.clicks} cliques, ${r2.ms} ms`);
    check(same, '2: JANTAR importado no pacote = CLI (project.json e seções)');
    check(r2.problems.length === 0, `2: 0 erros de console/HTTP (${r2.problems.join(' | ')})`);
    check(sha(src.file) === before, '2: original intacto (SHA-256 + data)');
  } else console.log('PULADO 2 (sem o JANTAR local)');
} catch (e) {
  check(false, `roteiro parou: ${(e as Error).stack ?? (e as Error).message}`);
} finally {
  server?.kill();
  await browser.close().catch(() => undefined);
  result['checks'] = checks;
  const file = join(OUT, `portable-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(result, null, 2));
  console.log(`\nResultado: ${file}`);
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const failed = checks.filter((c) => !c.ok).length;
console.log(failed ? `\n${failed} verificação(ões) FALHARAM.` : `\nTodas as ${checks.length} verificações OK.`);
process.exit(failed ? 1 : 0);
