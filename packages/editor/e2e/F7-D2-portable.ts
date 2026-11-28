/**
 * Roteiro da D2 (F7) no PACOTE PORTÁTIL (PLANO_F7 D2 (h)): o pacote montado por `launcher/package.ts` (a mesma pasta que
 * vira o zip), rodando o servidor do PRÓPRIO pacote (`node\node.exe` + `app\server.mjs`) com um PATH SEM Node e SEM Git,
 * a pasta de projetos fora do repositório e o MODO DE TESTE do servidor (`VNBOBO_TEST=1` + as hospedagens FALSAS do
 * `@vnbobo/deploy/testing`, com o receptor git em JS — nada de Git em lugar nenhum; o cofre DPAPI numa pasta de teste):
 *
 * 1. configurar o GitHub Pages pela janela do Publicar (contado à parte);
 * 2. Publicar → Publicar agora = 2 cliques → "No ar ✓"; o repositório falso = o site menos os excluídos (hashes),
 *    1 commit; `og:image` absoluto e `noindex`; QR do site = o endereço;
 * 3. canário 0 no navegador, na saída do servidor do pacote, no projeto, no site e no cofre; nunca um campo de senha;
 * 4. 0 erros de console/HTTP; nenhum pedido para fora do PC.
 *
 * Projeto: CÓPIA do Salve (JSON copiados, imagens por LINKS FÍSICOS — o original não muda) ou, sem `local/`, a fixture
 * sintética. Uso: `node packages/editor/e2e/F7-D2-portable.ts [--headed] [--stage <pasta já montada>]`. Resultado
 * (privado): `local/.cache/editor/F7-D2/portable-<data>.json`.
 *
 * Dono: D2 (F7).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import QRCode from 'qrcode';
import { scanTreeForCanary } from '@vnbobo/deploy/testing';
import { buildPortable } from '../launcher/package.ts';
import { QR_OPTIONS } from '../src/deploy/qr.ts';
import { installCounter, OPTIONAL_404 } from './E14-lib.ts';
import {
  CANARY_TOKEN,
  D2Report,
  D2_OUT,
  browserStorageText,
  canaryHits,
  configureGitHub,
  isExcludedFromBranch,
  publishTwoClicks,
  remoteBlobs,
  secretFieldHits,
  siteBlobs,
  startFakeHosts,
  watchSecretFields,
} from './F7-D2-lib.ts';
import { FOREGROUND_ARGS, REPO_ROOT, launchEdge, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const stageArg = args.indexOf('--stage') >= 0 ? args[args.indexOf('--stage') + 1] : undefined;
const report = new D2Report('portable');
const work = mkdtempSync(join(tmpdir(), 'vnbobo-d2-portatil-'));
const salve = join(REPO_ROOT, 'local', 'projects', 'salve');
const hasSalve = existsSync(join(salve, 'project.json'));

/** Copia um projeto: JSON e pastas pequenas copiados; `assets/` por links físicos (nunca escritos — troca atômica). */
function copyProject(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    if (e.name === 'publish.json') continue;
    if (e.name === 'assets' && e.isDirectory()) {
      mkdirSync(join(dst, 'assets'), { recursive: true });
      for (const f of readdirSync(join(src, 'assets'))) linkSync(join(src, 'assets', f), join(dst, 'assets', f));
    } else cpSync(join(src, e.name), join(dst, e.name), { recursive: true });
  }
}

let server: ChildProcess | null = null;
let serverOut = '';
const hosts = await startFakeHosts({
  repo: hasSalve ? 'salve' : 'demo',
  vaultDir: join(work, 'cofre'),
  backend: 'js',
});
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  // --- o pacote ------------------------------------------------------------------------------------------------------
  let root: string;
  if (stageArg) root = join(resolve(stageArg), 'VNbobo');
  else {
    const stage = join(work, 'montagem');
    const built = await buildPortable({ out: join(work, 'VNbobo-portatil.zip'), stage, log: () => undefined });
    report.set('package', { ms: Math.round(built.ms), zipBytes: built.zipBytes, files: built.files });
    root = join(stage, 'VNbobo');
  }
  report.check(
    existsSync(join(root, 'app', 'server.mjs')) && existsSync(join(root, 'node', 'node.exe')),
    'pacote montado (node\\node.exe + app\\server.mjs)',
  );

  // --- projeto na pasta de projetos do pacote (fora do repositório) --------------------------------------------------
  const projects = join(work, 'Documentos', 'VNbobo');
  const projectId = hasSalve ? 'salve' : 'demo';
  const projectDir = join(projects, projectId);
  if (hasSalve) copyProject(salve, projectDir);
  else cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), projectDir, { recursive: true });
  // a capa do link (Jogo › Tela de Título): sem ela — e sem o Edge para FOTOGRAFAR o 1º slide, que o pacote não traz
  // — o site sai sem `og:image` (nota "escolha uma capa"); o roteiro escolhe uma imagem do projeto, como a pessoa faria
  const pj = join(projectDir, 'project.json');
  const project = JSON.parse(readFileSync(pj, 'utf8')) as { assets: Record<string, { kind: string }>; cover?: unknown };
  const hadCover = project.cover !== undefined;
  if (!hadCover) {
    project.cover = { image: Object.entries(project.assets).find(([, a]) => a.kind === 'image')?.[0] };
    writeFileSync(pj, JSON.stringify(project, null, 2));
  }
  report.set('project', { id: projectId, salve: hasSalve, coverChosenByScript: !hadCover });

  // --- servidor do pacote: sem Node, sem Git, no modo de teste --------------------------------------------------------
  const sysRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => k.toUpperCase() !== 'PATH' && !k.toUpperCase().startsWith('NODE') && !k.toUpperCase().startsWith('GIT'),
    ),
  );
  env['PATH'] = `${sysRoot}\\System32;${sysRoot};${sysRoot}\\System32\\WindowsPowerShell\\v1.0`;
  Object.assign(env, hosts.env);
  delete env['VITEST'];
  const where = (exe: string): number | null =>
    spawnSync(`${sysRoot}\\System32\\where.exe`, [exe], { env, encoding: 'utf8' }).status;
  report.check(where('node') !== 0 && where('git') !== 0, 'sem Node e sem Git no PATH do servidor do pacote');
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
    const limit = setTimeout(
      () => fail(new Error(`o servidor do pacote não respondeu em 60 s:\n${serverOut}`)),
      60_000,
    );
    const tick = setInterval(() => {
      const m = /Endereço: (http:\/\/localhost:\d+\/)/.exec(serverOut);
      if (m) {
        clearInterval(tick);
        clearTimeout(limit);
        done(m[1] as string);
      }
    }, 20);
  });

  // --- Edge ----------------------------------------------------------------------------------------------------------
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const external: string[] = [];
  await context.route(
    (u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && (u.protocol === 'http:' || u.protocol === 'https:'),
    (r) => {
      external.push(r.request().url());
      return r.abort();
    },
  );
  const page = await context.newPage();
  const problems = watchProblems(page);
  const bodies: string[] = [];
  page.on('response', (r) => {
    if (!/\/__vnbobo\/(publish|deploy|api|preview|update)\//.test(r.url())) return;
    void r
      .text()
      .then((t) => bodies.push(t))
      .catch(() => undefined);
  });
  await watchSecretFields(page);
  await page.goto(`${base}?project=local/${projectId}`);
  const opened = await waitOpened(page, 180_000);
  report.check(opened.ok, `abrir ${projectId} no editor do pacote`, opened.errors);
  await installCounter(page);

  const conf = await configureGitHub(page, { owner: hosts.owner, repo: hosts.repo, token: CANARY_TOKEN });
  report.set('configure', conf);
  report.check(true, `1: configurar o GitHub Pages: ${conf.actions} ações (${conf.labels.join(' → ')}), ${conf.ms} ms`);
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });

  const r1 = await publishTwoClicks(page, async () => {
    await page.screenshot({ path: join(D2_OUT, 'portable-1-confirm.png') });
  });
  report.set('round1', r1);
  const clicks = r1.actions - (r1.tabClicked ? 1 : 0);
  report.check(
    r1.phase === 'live' && clicks === 2,
    `2: Publicar → Publicar agora = ${clicks} cliques${r1.tabClicked ? ' (+1 guia Jogo)' : ''} → "No ar ✓" em ${(r1.totalMs / 1000).toFixed(1)} s (resumo ${(r1.toConfirmMs / 1000).toFixed(1)} s, envio ${(r1.sendMs / 1000).toFixed(1)} s)`,
    r1.labels,
  );
  await page.screenshot({ path: join(D2_OUT, 'portable-2-live.png') });
  const p1 = r1.plan as { clientMs?: unknown; timings?: unknown } | null;
  report.set('stages', { client: p1?.clientMs ?? null, server: p1?.timings ?? null });
  report.check(
    r1.summaryText.includes(`repositório ${hosts.owner}/${hosts.repo}`) && r1.focusOnCancel,
    '2: o resumo com o DESTINO; foco em Cancelar',
    r1.summaryText,
  );
  const outDir = r1.result?.outDir ?? '';
  report.check(
    resolve(outDir).startsWith(resolve(`${projects} - publicados`)),
    '2: o site fica em "<pasta de projetos> - publicados\\<id>" (fora do repositório)',
    outDir,
  );
  const local = siteBlobs(outDir);
  const remote = await remoteBlobs(hosts.git);
  const expected = [...local].filter(([p]) => !isExcludedFromBranch(p));
  const diff = expected.filter(([p, sha]) => remote.get(p) !== sha).map(([p]) => p);
  report.check(
    diff.length === 0 && remote.size === expected.length && (await hosts.git.commitCount()) === 1,
    `2: repositório = site (${local.size}) menos os excluídos = ${remote.size}, mesmos hashes, 1 commit`,
    diff.slice(0, 10),
  );
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  const og = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
  const robots = /<meta[^>]+name="robots"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
  const ogUrl = /<meta[^>]+property="og:url"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
  report.check(ogUrl === hosts.siteUrl && robots === 'noindex,nofollow', '2: og:url no endereço lembrado e noindex', {
    ogUrl,
    robots,
  });
  // a capa foi escolhida (acima): o `og:image` TEM de sair, ABSOLUTO no endereço lembrado (critério (e) no pacote).
  // Sem ele: no pacote o `loadSharp` de `cli/src/cover.ts` resolve o `sharp` a partir do `@vnbobo/assets`, que no
  // `server.mjs` está EMPACOTADO (não existe em `app/node_modules`) — pedido G15 (PLANO_F7 §2.2), do dono da CLI
  const coverNote = (r1.result?.notes ?? []).find((n) => /capa|og:image|prévia de link/i.test(n)) ?? null;
  report.check(
    !!og && og.startsWith(hosts.siteUrl),
    '2: og:image ABSOLUTO no endereço lembrado (a capa escolhida sai no pacote)',
    { og, coverNote, notes: r1.result?.notes },
  );
  await page.getByRole('button', { name: 'QR do site' }).click();
  const qr = page.getByTestId('deploy-qr');
  await qr.waitFor();
  const src = decodeURIComponent(
    ((await qr.getAttribute('src')) ?? '').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''),
  );
  report.check(src === (await QRCode.toString(hosts.siteUrl, QR_OPTIONS)), '2: QR do site = o endereço');

  // canário
  const storage = await browserStorageText(page);
  const hits: Record<string, number> = {
    navegador: canaryHits(storage.text),
    respostas: canaryHits(bodies.join('\n')),
    servidorDoPacote: canaryHits(serverOut),
    projeto: scanTreeForCanary(projectDir).length,
    site: scanTreeForCanary(outDir).length,
    cofre: scanTreeForCanary(join(work, 'cofre')).length,
    objetosGit: canaryHits(await hosts.git.allObjectsContent()),
  };
  report.set('canary', hits);
  report.check(
    Object.values(hits).every((n) => n === 0),
    `3: canário 0 em ${Object.keys(hits).length} lugares`,
    hits,
  );
  report.check((await secretFieldHits(page)).length === 0, '3: nunca um campo de senha nem <form> no campo do token');
  report.check(problems.filter((p) => !OPTIONAL_404.test(p)).length === 0, '4: 0 erros de console/HTTP', problems);
  report.check(external.length === 0, '4: nenhum pedido para fora do PC', external);
  await context.close();
} catch (e) {
  report.check(false, 'roteiro parou', `${(e as Error).stack ?? String(e)}\n--- servidor:\n${serverOut.slice(-3000)}`);
} finally {
  server?.kill();
  await browser.close().catch(() => undefined);
  await hosts.close().catch(() => undefined);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const path = report.write();
console.log(`\n${report.ok ? 'VERDE' : 'VERMELHO'} — ${path}`);
process.exit(report.ok ? 0 : 1);
