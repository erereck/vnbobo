/**
 * ACEITAÇÃO DA F7 — (a) O CAMINHO DO ERICK (`docs/PLANO_F7.md`, AC1 (a)) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * do editor, o servidor no MODO DE TESTE (`VNBOBO_TEST=1`) e o GitHub FALSO do `@vnbobo/deploy/testing` (REST + remoto
 * git + site "no ar", só `127.0.0.1`; o token é o CANÁRIO sintético — nenhum token real, nada publicado de verdade).
 * Projeto: CÓPIA do SUB (`copyLocalProject`; sem `local/`, a fixture sintética):
 *
 * 1. a conta configurada uma vez (contada À PARTE — "depois da conta configurada");
 * 2. abrir → **corrigir um texto** → Publicar (o destino lembrado: GitHub Pages) → **Publicar agora** → "No ar ✓" →
 *    **Copiar link**: ≤ 2 cliques do Publicar ao envio; o repositório falso = o site local menos os excluídos (hashes
 *    de blob), 1 commit; o `index.html` com `og:image` ABSOLUTO no endereço e `noindex`; o QR = o endereço;
 * 3. outra correção → o 2º envio leva SÓ o que mudou (≤ 5 arquivos; bytes no pack ≤ pedaço + `build.json` +
 *    `retained.json` comprimidos + 10 KB) e o repositório continua com 1 commit; a confirmação não se pula (Enter no
 *    resumo = Cancelar, Ctrl+B e o salvamento automático não enviam, o duplo clique em "Publicar agora" = 1 envio);
 * 4. o site do repositório jogado no Android emulado (800 × 360, toques) e a correção dentro do site publicado;
 * 5. CANÁRIO em TODA saída (AC1 (d)): navegador (DOM, campos, `localStorage`, `sessionStorage`, IndexedDB, cookies),
 *    respostas das rotas, logs do servidor e do processo, projeto, site, cache, cofre, objetos git e os PROCESSOS
 *    FILHOS do servidor (argv, ambiente, stdout, stderr — `spyChildren`); nunca um campo de senha; 0 erro de
 *    console/HTTP; nenhum pedido para fora do PC.
 *
 * "3 rodadas verdes seguidas": `--rounds 3` roda o roteiro 3 vezes, cada uma num PROCESSO novo (build, cópia,
 * hospedagens e cofre novos), e só fica verde se as 3 forem.
 *
 * Uso: `node packages/editor/e2e/F7-AC1-erick.ts [--rounds 3] [--headed] [--js-git]`. Resultado (privado):
 * `local/.cache/editor/F7-AC1/erick-r<n>-<data>.json` (+ `erick-rodadas-<data>.json` com `--rounds`).
 *
 * Dono: AC1 (F7).
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { freemem, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import QRCode from 'qrcode';
import { scanChildForCanary, scanTreeForCanary } from '@vnbobo/deploy/testing';
import type { Page } from 'playwright-core';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { QR_OPTIONS } from '../src/deploy/qr.ts';
import { clickThumb, installCounter, machineLoad, openSite, OPTIONAL_404, st } from './E14-lib.ts';
import { AC1Report, AC1_OUT, spyChildren } from './F7-AC1-lib.ts';
import {
  CANARY_TOKEN,
  browserStorageText,
  canaryHits,
  configureGitHub,
  dirSize,
  exportRemoteTree,
  internalTextIn,
  isExcludedFromBranch,
  linkAssetsCache,
  publishState,
  publishTwoClicks,
  remoteBlobs,
  ribbonPublish,
  runBySearch,
  secretFieldHits,
  siteBlobs,
  startFakeHosts,
  waitPhase,
  watchSecretFields,
} from './F7-D2-lib.ts';
import {
  copyLocalProject,
  EDITOR_DIR,
  FOREGROUND_ARGS,
  launchEdge,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const arg = (n: string): string | undefined => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : undefined);
const HEADED = args.includes('--headed');
const JS_GIT = args.includes('--js-git');
const ROUNDS = Number(arg('--rounds') ?? '1');

// ---------------------------------------------------------------------------------------------------------------------
// --rounds N: N processos novos, em sequência; verde só com as N verdes
// ---------------------------------------------------------------------------------------------------------------------
if (ROUNDS > 1 && !args.includes('--child')) {
  const startedAt = new Date().toISOString();
  const rounds: Record<string, unknown>[] = [];
  for (let r = 1; r <= ROUNDS; r++) {
    const load = await machineLoad();
    console.log(`\n=== rodada ${r}/${ROUNDS} (carga ${load} %) ===`);
    const t0 = performance.now();
    const pass = args.filter((a, i) => a !== '--rounds' && args[i - 1] !== '--rounds');
    const code = await new Promise<number>((done) => {
      const child = spawn(
        process.execPath,
        [join(EDITOR_DIR, 'e2e', 'F7-AC1-erick.ts'), ...pass, '--child', '--round', String(r)],
        {
          cwd: REPO_ROOT,
          stdio: 'inherit',
        },
      );
      child.on('close', (c) => done(c ?? 1));
    });
    const files = readdirSync(AC1_OUT)
      .filter((f) => f.startsWith(`erick-r${r}-`) && f.endsWith('.json'))
      .sort();
    const last = files.at(-1);
    const summary = last ? (JSON.parse(readFileSync(join(AC1_OUT, last), 'utf8')) as Record<string, unknown>) : null;
    rounds.push({
      round: r,
      ok: code === 0,
      ms: Math.round(performance.now() - t0),
      loadBefore: load,
      report: last ?? null,
      passed: summary?.['passed'] ?? null,
      total: summary?.['total'] ?? null,
      clicks: (summary?.['data'] as Record<string, unknown> | undefined)?.['clicksPublish'] ?? null,
      liveMs: (summary?.['data'] as Record<string, unknown> | undefined)?.['liveMs'] ?? null,
    });
  }
  const allGreen = rounds.every((r) => r['ok']);
  const out = join(AC1_OUT, `erick-rodadas-${startedAt.slice(0, 19).replace(/[:T]/g, '-')}.json`);
  writeFileSync(out, `${JSON.stringify({ startedAt, rounds: ROUNDS, allGreen, board: rounds }, null, 2)}\n`);
  console.log('\nPlacar:');
  for (const r of rounds)
    console.log(
      `${r['ok'] ? 'ok    ' : 'FALHOU'} rodada ${String(r['round'])} — ${String(r['passed'])}/${String(r['total'])} (${String(r['ms'])} ms)`,
    );
  console.log(`\n${allGreen ? `VERDE — ${ROUNDS} rodadas verdes seguidas` : 'VERMELHO'} — ${out}`);
  process.exit(allGreen ? 0 : 1);
}

// ---------------------------------------------------------------------------------------------------------------------
// uma rodada
// ---------------------------------------------------------------------------------------------------------------------
const ROUND = arg('--round') ?? '1';
const report = new AC1Report(`erick-r${ROUND}`);
const MARK1 = ' (correção 1)';
const MARK2 = ' (correção 2)';
const hasSub = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const work = mkdtempSync(join(tmpdir(), 'vnbobo-ac1-erick-'));

// --- registro do processo (o canário varre o que o servidor e o roteiro escreveram) -----------------------------------
const processLog: string[] = [];
for (const k of ['log', 'warn', 'error', 'info'] as const) {
  const real = console[k].bind(console);
  console[k] = (...a: unknown[]) => {
    processLog.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
    real(...a);
  };
}
// --- espião dos processos filhos (o servidor do editor roda NESTE processo) ------------------------------------------
const spy = spyChildren();

let projectId: string;
let chapter: string | null;
let server: ProjectServerOptions;
let projectDir: string;
const cleanups: (() => void | Promise<void>)[] = [];
if (hasSub) {
  const copy = copyLocalProject('subteste');
  cleanups.push(() => copy.cleanup());
  projectId = 'subteste';
  chapter = 'ep3';
  server = copy.server;
  projectDir = copy.dir;
} else {
  const root = join(work, 'projetos');
  projectId = 'demo';
  chapter = null;
  projectDir = join(root, 'demo');
  cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), projectDir, { recursive: true });
  server = { roots: { local: root } };
}
rmSync(join(projectDir, 'publish.json'), { force: true });
const localRoot = server.roots?.local as string;
const sitesDir = join(dirname(localRoot), `${localRoot.split(/[\\/]/).pop()} - publicados`);
cleanups.push(() => rmSync(sitesDir, { recursive: true, force: true }));
report.set('project', { id: projectId, sub: hasSub, round: ROUND });

const cacheDir = join(work, 'cache');
report.set('cacheLinks', linkAssetsCache(join(REPO_ROOT, 'local', '.cache', 'assets'), join(cacheDir, 'assets')));

const vault = join(work, 'cofre');
mkdirSync(vault, { recursive: true });
const hosts = await startFakeHosts({ repo: projectId, vaultDir: vault, ...(JS_GIT ? { backend: 'js' as const } : {}) });
cleanups.push(() => hosts.close());
const envBefore = { ...process.env };
Object.assign(process.env, hosts.env);
report.set('git', hosts.git.backend);

// player FIXO (cópia congelada agora — outros agentes podem reconstruir o player no meio; ver F7-D2-publish.ts)
const cli = await import('@vnbobo/cli/site');
const resolved = await cli.resolvePlayerDist(cli.vnboboPaths(REPO_ROOT), (m) => console.log(m));
const playerDist = join(work, 'player');
cpSync(resolved.dir, playerDist, { recursive: true, filter: (p) => !p.endsWith('.map') });
const { createPublishRoute } = await import('../dev/publish-route.ts');
const { createDeployRoute } = await import('../dev/deploy-route.ts');
const { loadRouteFiles } = await import('../dev/project-server.ts');
const loaded = await loadRouteFiles((m) => console.log(`rotas: ${m}`));
const fixed = [createPublishRoute({ playerDist }), createDeployRoute({ playerDist })];
const routes: Pick<ProjectServerOptions, 'routes' | 'noRouteFiles'> = {
  noRouteFiles: true,
  routes: [...loaded.filter((r) => !fixed.some((f) => f.prefix === r.prefix)), ...fixed],
};
report.set('player', { pinned: true, from: resolved.source });

const serverLogs: string[] = [];
async function abort(e: unknown): Promise<never> {
  report.check(false, 'preparação parou', (e as Error).stack ?? String(e));
  for (const c of cleanups.reverse()) await Promise.resolve(c()).catch(() => undefined);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  console.log(`\nVERMELHO — ${report.write()}`);
  process.exit(1);
}
const editor = await startEditor({
  build: true,
  server: { ...server, ...routes, cacheDir, log: (m) => serverLogs.push(m) },
}).catch(abort);
cleanups.push(() => editor.close());
report.set('editorBuildMs', Math.round(editor.buildMs ?? 0));
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
cleanups.push(() => browser.close());

const dialogTexts: string[] = [];
const dialogText = async (page: Page): Promise<void> => {
  const t = await page
    .getByTestId('publish-dialog')
    .innerText()
    .catch(() => '');
  if (t) dialogTexts.push(t);
};

/** A caixa de texto livre (nada por cima) de um slide visível do capítulo — a que o Erick corrige. */
async function textTarget(page: Page): Promise<{ slide: string; text: string } | null> {
  return st<{ slide: string; text: string } | null>(
    page,
    `(s, ch) => {
      const chs = s.doc.project.chapters.filter((c) => !ch || c.id === ch);
      const plain = (o) => (o.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('');
      for (const c of chs) for (const id of c.sections.flatMap((x) => x.slides)) {
        const slide = s.doc.slides[id];
        if (!slide || slide.hidden) continue;
        const all = slide.objects;
        const free = (o) => {
          const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
          return all.slice(all.indexOf(o) + 1).every((u) => u.hidden || cx < u.x || cx > u.x + u.w || cy < u.y || cy > u.y + u.h);
        };
        const t = all.find((o) => !o.hidden && !o.locked && o.kind === 'shape' && plain(o).length >= 4 && o.w >= 80 && !o.on && free(o));
        if (t) return { slide: id, text: t.id };
      }
      return null;
    }`,
    chapter,
  );
}

/** Corrige o texto pela interface: duplo clique na caixa, fim do texto, digita, Esc. Devolve o texto. */
async function correct(page: Page, tgt: { slide: string; text: string }, mark: string): Promise<string> {
  await clickThumb(page, tgt.slide);
  const tb = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${tgt.text}"]`).first().boundingBox();
  if (!tb) throw new Error('caixa de texto fora do palco');
  await page.mouse.dblclick(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: unknown } } } } }
      ).__vnboboEditor.store.getState().view.editingText !== null,
    null,
    { timeout: 10_000 },
  );
  await page.keyboard.press('Control+End');
  await page.keyboard.type(mark);
  await page.keyboard.press('Escape');
  return st<string>(
    page,
    '(s, a) => (s.doc.slides[a.slide].objects.find((o) => o.id === a.text)?.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\\n")',
    tgt,
  );
}

try {
  const found = scanBuild(editor.outDir ?? '');
  report.check(found.length === 0, '0: nada de texto interno no JS do build de produção', found);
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
    if (!/\/__vnbobo\/(publish|deploy|api|preview|update|import|scripts)\//.test(r.url())) return;
    void r
      .text()
      .then((t) => bodies.push(t))
      .catch(() => undefined);
  });
  await watchSecretFields(page);
  await page.goto(`${editor.base}?project=local/${projectId}${chapter ? `&chapter=${chapter}` : ''}`);
  const opened = await waitOpened(page, 180_000);
  report.check(opened.ok, 'abrir a cópia do projeto', opened.errors);
  await installCounter(page);

  // ---------------------------------------------------------------------------------------------------------------
  // 1. a conta configurada uma vez (contada à parte)
  // ---------------------------------------------------------------------------------------------------------------
  const conf = await configureGitHub(page, {
    owner: hosts.owner,
    repo: hosts.repo,
    token: CANARY_TOKEN,
    onConnected: async () => {
      await page.evaluate((t) => navigator.clipboard.writeText(t), CANARY_TOKEN);
      await page.getByRole('button', { name: 'Limpar a área de transferência' }).click();
      await dialogText(page);
    },
  });
  report.set('configure', { actions: conf.actions, labels: conf.labels, ms: conf.ms });
  report.check(
    /vence em \d+ dias/.test(conf.connectedText),
    `1: conta do GitHub configurada uma vez (${conf.actions} ações: ${conf.labels.join(' → ')}) — "Conta conectada" com a validade`,
    conf.connectedText,
  );
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });

  // ---------------------------------------------------------------------------------------------------------------
  // 2. corrigir um texto → Publicar → Publicar agora → No ar ✓ → Copiar link
  // ---------------------------------------------------------------------------------------------------------------
  const tgt = await textTarget(page);
  if (!tgt) throw new Error('nenhuma caixa de texto para corrigir');
  report.set('corrected', tgt);
  const t1 = await correct(page, tgt, MARK1);
  report.check(t1.endsWith(MARK1), `2: texto corrigido pela interface (slide ${tgt.slide}, ${tgt.text})`);
  const load1 = await machineLoad();
  const r1 = await publishTwoClicks(page, async () => {
    await dialogText(page);
    await page.screenshot({ path: join(AC1_OUT, `erick-r${ROUND}-1-confirm.png`) });
  });
  const clicks1 = r1.actions - (r1.tabClicked ? 1 : 0);
  report.set('clicksPublish', clicks1);
  report.set('liveMs', r1.totalMs);
  report.set('round1', {
    labels: r1.labels,
    tabClicked: r1.tabClicked,
    toConfirmMs: r1.toConfirmMs,
    sendMs: r1.sendMs,
    machineLoadPct: load1,
    freeMemMB: Math.round(freemem() / 1e6),
    summary: r1.plan?.summary ?? null,
  });
  report.check(
    r1.phase === 'live' && clicks1 <= 2,
    `2: Publicar → Publicar agora = ${clicks1} cliques do Publicar ao envio${r1.tabClicked ? ' (+1 para abrir a guia Jogo)' : ''} e "No ar ✓" em ${(r1.totalMs / 1000).toFixed(1)} s (resumo ${(r1.toConfirmMs / 1000).toFixed(1)} s, envio ${(r1.sendMs / 1000).toFixed(1)} s; carga ${load1} %)`,
    r1.labels,
  );
  report.check(
    r1.focusOnCancel &&
      r1.summaryText.includes(`GitHub Pages · conta ${hosts.owner} · repositório ${hosts.owner}/${hosts.repo}`) &&
      r1.summaryText.includes(hosts.siteUrl) &&
      r1.warnings.some((w) => /PÚBLICO/.test(w)),
    '2: o resumo mostra o DESTINO (conta e repositório), o endereço e o aviso de repositório PÚBLICO; o foco começa em Cancelar',
    { summary: r1.summaryText.slice(0, 400), warnings: r1.warnings },
  );
  await dialogText(page);
  const href = await page.getByTestId('deploy-link').getAttribute('href');
  await page.getByRole('button', { name: 'Copiar link' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  report.check(
    href === hosts.siteUrl && copied === hosts.siteUrl,
    '2: "No ar ✓" com o link; Copiar link põe o endereço na área de transferência (pronto para mandar)',
    { href, copied },
  );
  await page.getByRole('button', { name: 'QR do site' }).click();
  const qr = page.getByTestId('deploy-qr');
  await qr.waitFor();
  const qrSrc = decodeURIComponent(
    ((await qr.getAttribute('src')) ?? '').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''),
  );
  const qrWant = await QRCode.toString(hosts.siteUrl, QR_OPTIONS);
  report.check(qrSrc === qrWant, '2: o QR do site codifica EXATAMENTE o endereço');
  await page.screenshot({ path: join(AC1_OUT, `erick-r${ROUND}-2-live.png`) });
  const outDir = r1.result?.outDir ?? '';
  const local1 = siteBlobs(outDir);
  const remote1 = await remoteBlobs(hosts.git);
  const expected = [...local1].filter(([p]) => !isExcludedFromBranch(p));
  const diff = expected.filter(([p, sha]) => remote1.get(p) !== sha).map(([p]) => p);
  const extra = [...remote1.keys()].filter((p) => !local1.has(p) || isExcludedFromBranch(p));
  const fsck1 = await hosts.git.fsck();
  report.check(
    diff.length === 0 && extra.length === 0 && remote1.size === expected.length,
    `2: repositório falso = site local (${local1.size} arquivos) menos os excluídos = ${remote1.size}, com os MESMOS hashes de blob`,
    { diff: diff.slice(0, 10), extra: extra.slice(0, 10) },
  );
  report.check(
    (await hosts.git.commitCount()) === 1 && fsck1.ok && hosts.github.blobCreates === 0,
    `2: 1 commit no repositório, fsck limpo (${hosts.git.backend}), 0 chamadas à API de blobs`,
    fsck1.output,
  );
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  const og = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
  const robots = /<meta[^>]+name="robots"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
  const liveHtml = await (await fetch(`${hosts.live.url.replace(/\/$/, '')}/index.html`)).text();
  report.check(
    !!og &&
      og.startsWith(hosts.siteUrl) &&
      /^https:\/\//.test(og) &&
      robots === 'noindex,nofollow' &&
      liveHtml === html,
    '2: index.html publicado com og:image ABSOLUTO no endereço e noindex (o "no ar" = o local)',
    { og, robots },
  );
  hosts.github.resetCounters();
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });

  // ---------------------------------------------------------------------------------------------------------------
  // 3. outra correção → a confirmação não se pula → o 2º envio só com o que mudou, 1 commit
  // ---------------------------------------------------------------------------------------------------------------
  const t2 = await correct(page, tgt, MARK2);
  report.check(t2.endsWith(MARK2), '3: segunda correção no mesmo texto');
  const pushesBefore = hosts.git.pushes.length;
  await page.waitForTimeout(4500);
  report.check(
    hosts.git.pushes.length === pushesBefore && (await page.getByTestId('publish-dialog').count()) === 0,
    '3: o salvamento automático (diário, 3 s ocioso) não abre nem envia nada',
  );
  await ribbonPublish(page, []);
  await waitPhase(page, ['confirm']);
  await page.waitForTimeout(100);
  const focus2 = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid'));
  await page.keyboard.press('Enter');
  const afterEnter = await waitPhase(page, ['idle', 'sending', 'live'], 30_000);
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(1500);
  report.check(
    focus2 === 'deploy-cancel' && afterEnter === 'idle' && hosts.git.pushes.length === pushesBefore,
    '3: Enter no resumo = Cancelar (o foco começa nele); Ctrl+B (Salvar) depois: nada enviado',
    { focus2, afterEnter },
  );
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });
  await runBySearch(page, 'publicar em', 'Publicar em…', []);
  await page.getByTestId('publish-dialog').waitFor();
  await page.waitForTimeout(1000);
  const reopened = (await publishState(page)).phase;
  report.check(
    reopened === 'idle' && hosts.git.pushes.length === pushesBefore,
    '3: reabrir a janela do Publicar não publica (fase "idle", nada enviado)',
    reopened,
  );
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });
  let bound = 0;
  let changedPaths: string[] = [];
  const r2 = await publishTwoClicks(
    page,
    async () => {
      const snap = await publishState(page);
      const local2 = siteBlobs(snap.result?.outDir ?? outDir);
      changedPaths = [...local2]
        .filter(([p, sha]) => !isExcludedFromBranch(p) && remote1.get(p) !== sha)
        .map(([p]) => p);
      for (const p of changedPaths)
        if (/^game\/(chapters\/.+\.json|build\.json|retained\.json)$/.test(p))
          bound += deflateSync(readFileSync(join(snap.result?.outDir ?? outDir, ...p.split('/'))), { level: 6 }).length;
      await dialogText(page);
    },
    { dblclick: true },
  );
  const s2 = (r2.plan?.summary ?? {}) as {
    files?: { new: number; changed: number; removed: number; kept: number };
    bytesOnWire?: number;
  };
  const files2 = s2.files ?? { new: -1, changed: -1, removed: -1, kept: -1 };
  const touched = files2.new + files2.changed + files2.removed;
  const pack2 = hosts.git.pushes.at(-1)?.packBytes ?? Infinity;
  const limit = bound + 10 * 1024;
  report.set('round2', { changedPaths, bound, limit, pack2, files2, bytesOnWire: s2.bytesOnWire, totalMs: r2.totalMs });
  report.check(
    r2.phase === 'live' && r2.stayedOpen && hosts.git.pushes.length === pushesBefore + 1,
    `3: o 2º envio "No ar ✓" em ${(r2.totalMs / 1000).toFixed(1)} s; DUPLO clique em "Publicar agora" = 1 envio só`,
    { phase: r2.phase, stayedOpen: r2.stayedOpen, pushes: hosts.git.pushes.length - pushesBefore },
  );
  report.check(
    touched >= 1 && touched <= 5 && (s2.bytesOnWire ?? Infinity) <= limit && pack2 <= limit,
    `3: só o que mudou: ${files2.new} novo(s), ${files2.changed} alterado(s), ${files2.removed} removido(s); bytes na rede ${s2.bytesOnWire} (resumo) e ${pack2} (pack recebido) ≤ ${limit}`,
    changedPaths,
  );
  const remote2 = await remoteBlobs(hosts.git);
  const local2 = siteBlobs(r2.result?.outDir ?? outDir);
  const diff2 = [...local2].filter(([p, sha]) => !isExcludedFromBranch(p) && remote2.get(p) !== sha).map(([p]) => p);
  report.check(
    (await hosts.git.commitCount()) === 1 && diff2.length === 0,
    '3: o repositório tem o site novo (hashes) e continua com 1 commit (só a versão atual)',
    diff2.slice(0, 10),
  );
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });
  // Jogar no Celular › Versão publicada: o QR é o do endereço
  await runBySearch(page, 'celular', 'Jogar no Celular', []);
  const pub = page.getByTestId('phone-published');
  await pub.waitFor({ timeout: 30_000 });
  await pub.getByRole('button', { name: 'Mostrar o QR da versão publicada' }).click();
  const pubQr = pub.getByTestId('phone-published-qr');
  await pubQr.waitFor();
  const pubSrc = decodeURIComponent(
    ((await pubQr.getAttribute('src')) ?? '').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''),
  );
  report.check(
    (await pub.getAttribute('data-url')) === hosts.siteUrl && pubSrc === qrWant,
    '3: Jogar no Celular › Versão publicada: o QR do endereço (o mesmo SVG)',
  );
  await runBySearch(page, 'celular', 'Jogar no Celular', []);

  // ---------------------------------------------------------------------------------------------------------------
  // 4. o site do repositório no Android emulado; a correção dentro do site
  // ---------------------------------------------------------------------------------------------------------------
  const served = join(work, 'no-ar');
  const exported = await exportRemoteTree(hosts.git, served);
  const sectionHit = (() => {
    const walk = (d: string): string | null => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) {
          const r = walk(p);
          if (r) return r;
        } else if (e.name.endsWith('.json') && readFileSync(p, 'utf8').includes(`${MARK1.trim()}${MARK2}`))
          return p
            .slice(served.length + 1)
            .split('\\')
            .join('/');
      }
      return null;
    };
    return existsSync(join(served, 'game')) ? walk(join(served, 'game')) : null;
  })();
  report.check(!!sectionHit, '4: as duas correções estão no site do repositório', sectionHit);
  const pages = await cli.serveStatic(served, { port: 0, host: '127.0.0.1', base: `/${hosts.repo}/` });
  cleanups.push(() => pages.close());
  const site = await openSite(browser, pages.url, true);
  try {
    const tapAction = async (action: string): Promise<void> => {
      const box = await site.page.locator(`[data-nv-action="${action}"]`).first().boundingBox({ timeout: 60_000 });
      if (!box) throw new Error(`sem [data-nv-action="${action}"]`);
      await site.tap(box.x + box.width / 2, box.y + box.height / 2);
    };
    await tapAction('tap-to-play');
    await site.page.waitForFunction(
      () => (window as unknown as { __vnbobo: { screen?(): string } }).__vnbobo.screen?.() === 'title',
      null,
      { timeout: 60_000 },
    );
    await tapAction('new-game');
    const t0 = Date.now();
    let slide: string | null = null;
    while (Date.now() - t0 < 60_000 && !(slide = await site.slide())) await site.page.waitForTimeout(100);
    await site.page.screenshot({ path: join(AC1_OUT, `erick-r${ROUND}-4-android.png`) });
    const errs = await site.errors();
    report.check(
      !!slide && errs.length === 0 && site.problems.length === 0,
      `4: o site do repositório (${exported} arquivos, num subcaminho como o Pages) jogado no Android 800 × 360 com toques: Toque para jogar → Novo jogo → ${slide}, 0 erro`,
      [...errs, ...site.problems],
    );
  } finally {
    await site.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // 5. canário em TODA saída (inclusive os processos filhos), campos de senha, erros, pedidos para fora
  // ---------------------------------------------------------------------------------------------------------------
  const storage = await browserStorageText(page);
  const children = spy.children;
  const childHits = children.flatMap((c) => scanChildForCanary(c).map((h) => ({ argv0: c.argv[0], where: h.where })));
  const where: Record<string, number> = {
    navegador: canaryHits(storage.text),
    respostas: canaryHits(bodies.join('\n')),
    logsDoServidor: canaryHits(serverLogs.join('\n')),
    logDoProcesso: canaryHits(processLog.join('\n')),
    projeto: scanTreeForCanary(projectDir).length,
    site: scanTreeForCanary(outDir).length,
    cofre: scanTreeForCanary(vault).length,
    objetosGit: canaryHits(await hosts.git.allObjectsContent()),
    processosFilhos: childHits.length,
  };
  for (const sub of ['published', 'sections'])
    if (existsSync(join(cacheDir, 'assets', sub)))
      where[`cache/${sub}`] = scanTreeForCanary(join(cacheDir, 'assets', sub)).length;
  if (existsSync(join(cacheDir, 'editor'))) where['cache/editor'] = scanTreeForCanary(join(cacheDir, 'editor')).length;
  const kinds: Record<string, number> = {};
  for (const c of children) {
    const k = (c.argv[0] ?? '?').split(/[\\/]/).pop()?.toLowerCase() ?? '?';
    kinds[k] = (kinds[k] ?? 0) + 1;
  }
  report.set('canary', where);
  report.set('children', { total: children.length, kinds, stdinBytes: children.reduce((n, c) => n + c.stdinBytes, 0) });
  report.check(
    Object.values(where).every((n) => n === 0),
    `5: canário 0 em ${Object.keys(where).length} lugares — inclusive ${children.length} processo(s) filho(s) (argv, ambiente, stdout, stderr: ${Object.entries(
      kinds,
    )
      .map(([k, n]) => `${k} ×${n}`)
      .join(', ')})`,
    { where, childHits: childHits.slice(0, 10) },
  );
  report.check(
    dirSize(vault).files >= 1 && existsSync(join(projectDir, 'publish.json')),
    '5: o token foi para o cofre (DPAPI, pasta de teste); o publish.json só tem o destino',
    dirSize(vault),
  );
  report.check(
    (await secretFieldHits(page)).length === 0,
    '5: nunca houve input[type=password] nem <form> no campo do token',
  );
  const internal = internalTextIn(dialogTexts.join('\n'));
  report.check(internal.length === 0, '5: nada de número de tarefa nem caminho de documento nas janelas', internal);
  const realProblems = problems.filter((p) => !OPTIONAL_404.test(p));
  report.check(realProblems.length === 0, '5: 0 erros de console/HTTP no editor', realProblems);
  report.check(external.length === 0, '5: nenhum pedido para fora do PC', external);
  await context.close();
} catch (e) {
  report.check(false, 'roteiro parou', (e as Error).stack ?? String(e));
} finally {
  spy.restore();
  for (const k of Object.keys(process.env)) if (!(k in envBefore)) delete process.env[k];
  for (const c of cleanups.reverse()) {
    try {
      await c();
    } catch {
      // limpeza: segue
    }
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const path = report.write();
const c = report.counts;
console.log(`\n${report.ok ? 'VERDE' : 'VERMELHO'} — rodada ${ROUND}: ${c.passed}/${c.total} — ${path}`);
process.exit(report.ok ? 0 : 1);
