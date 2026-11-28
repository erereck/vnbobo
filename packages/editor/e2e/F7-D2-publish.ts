/**
 * Roteiro da D2 (F7 — PUBLICAR COM 1 CLIQUE NO EDITOR) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO do editor
 * (`e2e/support.ts`), com o servidor no MODO DE TESTE (`VNBOBO_TEST=1`) e as hospedagens FALSAS do
 * `@vnbobo/deploy/testing` (GitHub REST + remoto git + site "no ar", só `127.0.0.1`; token = o CANÁRIO sintético).
 * Projeto: CÓPIA do SUB (`copyLocalProject`; sem `local/`, a fixture sintética). PLANO_F7 D2, "Pronto quando":
 *
 * 1. configurar o destino GitHub Pages pela janela do Publicar (Pesquisar → Publicar em… → Mudar destino → No GitHub
 *    Pages → usuário → colar o token → Conectar → Salvar destino) — contado À PARTE (a);
 * 2. **Publicar → Publicar agora = 2 cliques** e "No ar ✓" no fim; tempo do clique ao "No ar ✓" com o cache do build
 *    quente (≤ 3 min), carga da máquina registrada e o tempo de CADA etapa do resumo (gravar, saves, site, destino,
 *    impressão da pasta) (a); o resumo com o DESTINO (sem jargão), o endereço e os avisos (g); o foco
 *    começa em Cancelar (b); o repositório falso = o site local menos os excluídos (hashes de blob), 1 commit; o
 *    `index.html` publicado com `og:image` absoluto = o endereço e `noindex` (e); QR do site = o endereço (i);
 *    Copiar link;
 * 3. editar 1 texto → Publicar: Enter na confirmação (foco em Cancelar) e Ctrl+B NÃO publicam (b); de novo →
 *    resumo com ≤ 5 arquivos e bytes na rede ≤ pedaço + `build.json` + `retained.json` (comprimidos, como o git
 *    envia) + 10 KB, medido também no pack recebido (d); "Publicar agora" com DUPLO clique: a janela fica aberta até o
 *    "No ar ✓" e sai 1 envio só; o repositório continua com 1 commit;
 * 4. Jogar no Celular → "Versão publicada (de <data>)" com o QR do endereço (i); Contas de publicação lista a conta
 *    com "vence em N dias";
 * 5. CANÁRIO (c): DOM, campos, `localStorage`, `sessionStorage`, IndexedDB, cookies, respostas da rota, logs do
 *    servidor e do processo, `publish.json`, `editor.json`, pasta do projeto, do site, do cache e do cofre, objetos do
 *    git descomprimidos — 0 ocorrências; nunca houve `input[type=password]` nem `<form>` em volta do campo do token;
 * 6. o site publicado (servido pelo "no ar" falso) jogado no Android emulado 800 × 360 com toque: Toque para jogar →
 *    Novo jogo → 1º slide, 0 erros;
 * 7. nada de número de tarefa nem caminho de documento no build e nas janelas (j); 0 erros de console/HTTP no editor;
 *    nenhum pedido para fora do PC.
 *
 * Uso: `node packages/editor/e2e/F7-D2-publish.ts [--headed] [--js-git]` (`--js-git`: o receptor git em JS, sem o
 * `git http-backend`). Resultado (privado): `local/.cache/editor/F7-D2/publish-<data>.json` + prints.
 *
 * Dono: D2 (F7).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { freemem, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import QRCode from 'qrcode';
import { scanTreeForCanary } from '@vnbobo/deploy/testing';
import type { Page } from 'playwright-core';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { QR_OPTIONS } from '../src/deploy/qr.ts';
import { clickThumb, installCounter, machineLoad, openSite, OPTIONAL_404, st } from './E14-lib.ts';
import {
  CANARY_TOKEN,
  D2Report,
  D2_OUT,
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
  FOREGROUND_ARGS,
  launchEdge,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const JS_GIT = args.includes('--js-git');
const report = new D2Report('publish');
const MARK = ' (D2)';
const hasSub = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const work = mkdtempSync(join(tmpdir(), 'vnbobo-d2-publicar-'));

// --- registro do processo (o canário varre o que o servidor e o roteiro escreveram) ---------------------------------
const processLog: string[] = [];
for (const k of ['log', 'warn', 'error', 'info'] as const) {
  const real = console[k].bind(console);
  console[k] = (...a: unknown[]) => {
    processLog.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
    real(...a);
  };
}

// --- projeto: cópia do SUB (JSON; imagens do original, só leitura) ou a fixture sintética -----------------------------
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
// o roteiro é a 1ª publicação deste projeto: nada de destino lembrado de antes
rmSync(join(projectDir, 'publish.json'), { force: true });
const localRoot = server.roots?.local as string;
const sitesDir = join(dirname(localRoot), `${localRoot.split(/[\\/]/).pop()} - publicados`);
cleanups.push(() => rmSync(sitesDir, { recursive: true, force: true }));
report.set('project', { id: projectId, sub: hasSub });

// --- cache do build QUENTE (links físicos) --------------------------------------------------------------------------
const cacheDir = join(work, 'cache');
report.set('cacheLinks', linkAssetsCache(join(REPO_ROOT, 'local', '.cache', 'assets'), join(cacheDir, 'assets')));

// --- hospedagens falsas + modo de teste do servidor -----------------------------------------------------------------
const vault = join(work, 'cofre');
mkdirSync(vault, { recursive: true });
const hosts = await startFakeHosts({ repo: projectId, vaultDir: vault, ...(JS_GIT ? { backend: 'js' as const } : {}) });
cleanups.push(() => hosts.close());
const envBefore = { ...process.env };
Object.assign(process.env, hosts.env);
report.set('git', hosts.git.backend);

// --- player FIXO (cópia congelada agora): outros agentes reconstroem o player no meio da medida e a 2ª publicação
// levaria um player novo (W13, 1ª rodada: index.html, sw.js e o JS do player "alterados" sem ninguém mexer no jogo).
// `--fresh-player` = o servidor como no uso real (rotas dos arquivos, o player mais novo a cada build).
const FRESH_PLAYER = args.includes('--fresh-player');
let routes: Pick<ProjectServerOptions, 'routes' | 'noRouteFiles'> = {};
if (!FRESH_PLAYER) {
  const cli = await import('@vnbobo/cli/site');
  const resolved = await cli.resolvePlayerDist(cli.vnboboPaths(REPO_ROOT), (m) => console.log(m));
  const playerDist = join(work, 'player');
  cpSync(resolved.dir, playerDist, { recursive: true, filter: (p) => !p.endsWith('.map') });
  report.set('player', { pinned: true, from: resolved.source });
  const { createPublishRoute } = await import('../dev/publish-route.ts');
  const { createDeployRoute } = await import('../dev/deploy-route.ts');
  const { loadRouteFiles } = await import('../dev/project-server.ts');
  // TODAS as rotas que o despachante recolhe (atualização, importação, prévia, scripts…), trocando só a do Publicar e a
  // da publicação com 1 clique pelas de player fixo — a página consulta as outras (ex.: `update/status`)
  const loaded = await loadRouteFiles((m) => console.log(`rotas: ${m}`));
  const fixed = [createPublishRoute({ playerDist }), createDeployRoute({ playerDist })];
  routes = {
    noRouteFiles: true,
    routes: [...loaded.filter((r) => !fixed.some((f) => f.prefix === r.prefix)), ...fixed],
  };
  report.set(
    'routes',
    routes.routes?.map((r) => r.prefix),
  );
} else report.set('player', { pinned: false });

const serverLogs: string[] = [];
/** Falha ANTES do roteiro (o build do editor quebrado por outra tarefa, por exemplo): limpa e sai com o relatório. */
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

/**
 * O tempo do "resumo" por etapa (a página mede gravar e saves; o servidor, o site, o destino e a impressão da pasta) —
 * o que sobra (`resto`) é a ida e volta e o desenho da janela.
 */
type Round = Awaited<ReturnType<typeof publishTwoClicks>>;
interface Stages {
  save: number;
  saves: number;
  build: number;
  plan: number;
  fingerprint: number;
  server: number;
  rest: number;
}
function stagesOf(r: Round): Stages | null {
  const p = r.plan as
    | (Round['plan'] & {
        timings?: { build: number; plan: number; fingerprint: number; total: number };
        clientMs?: { save: number; saves: number; server: number };
      })
    | null;
  if (!p?.timings || !p.clientMs) return null;
  const { save, saves, server } = p.clientMs;
  return {
    save,
    saves,
    build: p.timings.build,
    plan: p.timings.plan,
    fingerprint: p.timings.fingerprint,
    server,
    rest: Math.max(0, r.toConfirmMs - save - saves - server),
  };
}
const stageText = (r: Round): string => {
  const s = stagesOf(r);
  const sec = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
  return s
    ? `gravar ${sec(s.save)}, saves ${sec(s.saves)}, site ${sec(s.build)}, destino ${sec(s.plan)}, impressão da pasta ${sec(s.fingerprint)}, servidor ${sec(s.server)}, resto ${sec(s.rest)}`
    : 'sem o tempo por etapa';
};

const dialogTexts: string[] = [];
const dialogText = async (page: Page): Promise<void> => {
  const t = await page
    .getByTestId('publish-dialog')
    .innerText()
    .catch(() => '');
  if (t) dialogTexts.push(t);
};

try {
  const found = scanBuild(editor.outDir ?? '');
  report.check(found.length === 0, '7: nada de texto interno no JS do build de produção', found);

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  // nada sai do PC: todo pedido que não é do próprio computador é barrado (e registrado)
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
    const u = r.url();
    if (!/\/__vnbobo\/(publish|deploy|api|preview|update)\//.test(u)) return;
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
  // 1. configurar o destino (contado à parte)
  // ---------------------------------------------------------------------------------------------------------------
  let clip = '';
  const conf = await configureGitHub(page, {
    owner: hosts.owner,
    repo: hosts.repo,
    token: CANARY_TOKEN,
    // "Limpar a área de transferência" (o token colado ainda está nela)
    onConnected: async () => {
      await page.evaluate((t) => navigator.clipboard.writeText(t), CANARY_TOKEN);
      await page.getByRole('button', { name: 'Limpar a área de transferência' }).click();
      clip = await page.evaluate(() => navigator.clipboard.readText());
      await dialogText(page);
    },
  });
  report.set('configure', conf);
  report.check(true, `1: configurar o GitHub Pages: ${conf.actions} ações (${conf.labels.join(' → ')}), ${conf.ms} ms`);
  report.check(
    /github\.com\/new\?name=/.test(conf.newRepoHref ?? '') &&
      /visibility=public/.test(conf.newRepoHref ?? '') &&
      /personal-access-tokens\/new\?.*contents=write.*pages=write/.test(conf.newRepoHref ?? ''),
    '1: "Criar o repositório" e "Criar o token" abririam o GitHub PREENCHIDO (nome, Public; Contents e Pages: write)',
    conf.newRepoHref,
  );
  await dialogText(page);
  report.check(
    /vence em (89|90) dias/.test(conf.connectedText) && /Win\+V/.test(conf.connectedText),
    '1: "Conta conectada" com a validade ("vence em N dias") e o lembrete do histórico da área de transferência',
    conf.connectedText,
  );
  report.check(canaryHits(clip) === 0, '1: "Limpar a área de transferência" sobrescreve o token');
  const pj = JSON.parse(readFileSync(join(projectDir, 'publish.json'), 'utf8')) as Record<string, unknown>;
  const target = (pj['targets'] as Record<string, unknown>[])[0] ?? {};
  report.check(
    pj['default'] === 'gh' &&
      pj['hideFromSearch'] === true &&
      target['owner'] === hosts.owner &&
      target['repo'] === hosts.repo &&
      target['siteUrl'] === hosts.siteUrl,
    '1: publish.json com o destino lembrado, o endereço e "Esconder dos buscadores" ligado (padrão)',
    pj,
  );
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });

  // ---------------------------------------------------------------------------------------------------------------
  // 2. Publicar → Publicar agora (2 cliques) → No ar ✓
  // ---------------------------------------------------------------------------------------------------------------
  const load1 = await machineLoad();
  const free1 = Math.round(freemem() / 1e6);
  const r1 = await publishTwoClicks(page, async () => {
    await dialogText(page);
    await page.screenshot({ path: join(D2_OUT, 'publish-1-confirm.png') });
  });
  report.set('round1', { ...r1, machineLoadPct: load1, freeMemMB: free1 });
  const clicks1 = r1.actions - (r1.tabClicked ? 1 : 0);
  report.check(
    r1.phase === 'live' && clicks1 === 2,
    `2: Publicar → Publicar agora = ${clicks1} cliques${r1.tabClicked ? ' (+1 para abrir a guia Jogo)' : ''} e "No ar ✓"`,
    r1.labels,
  );
  report.set('stages1', stagesOf(r1));
  report.check(
    r1.totalMs <= 180_000,
    `2: do clique ao "No ar ✓" ${(r1.totalMs / 1000).toFixed(1)} s (resumo em ${(r1.toConfirmMs / 1000).toFixed(1)} s — ${stageText(r1)}; envio ${(r1.sendMs / 1000).toFixed(1)} s; carga ${load1} %, ${free1} MB livres) — meta ≤ 3 min`,
  );
  report.check(r1.focusOnCancel, '2: na confirmação o foco começa em Cancelar');
  report.check(
    r1.summaryText.includes(`GitHub Pages · conta ${hosts.owner} · repositório ${hosts.owner}/${hosts.repo}`) &&
      !/branch|PUBLICAR\.md|\.github\//.test(r1.summaryVisible) &&
      /arquivos de instruções e configuração que o GitHub Pages não usa/.test(r1.summaryText) &&
      r1.summaryText.includes(hosts.siteUrl) &&
      /Esconder dos buscadores.*ligado/.test(r1.summaryText),
    '2: o resumo mostra o DESTINO (conta + repositório), o endereço e "Esconder dos buscadores: ligado" — sem jargão (branch, nomes de arquivo de configuração)',
    r1.summaryText,
  );
  report.check(
    r1.warnings.some((w) => /PÚBLICO/.test(w)) && r1.warnings.some((w) => /só (esta|a) versão|guarda só/i.test(w)),
    '2: avisos "repositório PÚBLICO" e "o repositório guarda só esta versão"',
    r1.warnings,
  );
  const live1 = await page.getByTestId('deploy-live').innerText();
  await dialogText(page);
  await page.screenshot({ path: join(D2_OUT, 'publish-2-live.png') });
  const href = await page.getByTestId('deploy-link').getAttribute('href');
  report.check(/No ar ✓/.test(live1) && href === hosts.siteUrl, '2: "No ar ✓" com o link do site', { live1, href });
  await page.getByRole('button', { name: 'Copiar link' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  report.check(copied === hosts.siteUrl, '2: Copiar link põe o endereço na área de transferência', copied);
  await page.getByRole('button', { name: 'QR do site' }).click();
  const qr = page.getByTestId('deploy-qr');
  await qr.waitFor();
  const qrSrc = decodeURIComponent(
    ((await qr.getAttribute('src')) ?? '').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''),
  );
  const qrWant = await QRCode.toString(hosts.siteUrl, QR_OPTIONS);
  report.check(qrSrc === qrWant, '2: o QR do site codifica EXATAMENTE o endereço (o mesmo SVG do qrcode)');
  // o repositório falso
  const outDir = r1.result?.outDir ?? '';
  const local1 = siteBlobs(outDir);
  const remote1 = await remoteBlobs(hosts.git);
  const expected = [...local1].filter(([p]) => !isExcludedFromBranch(p));
  const diff = expected.filter(([p, sha]) => remote1.get(p) !== sha).map(([p]) => p);
  const extra = [...remote1.keys()].filter((p) => !local1.has(p) || isExcludedFromBranch(p));
  report.check(
    diff.length === 0 && extra.length === 0 && remote1.size === expected.length,
    `2: repositório = site local (${local1.size} arquivos) menos os excluídos = ${remote1.size} com os MESMOS hashes`,
    { diff: diff.slice(0, 10), extra: extra.slice(0, 10) },
  );
  const commits1 = await hosts.git.commitCount();
  const fsck1 = await hosts.git.fsck();
  report.check(
    commits1 === 1 && fsck1.ok,
    `2: 1 commit no repositório, fsck limpo (${hosts.git.backend})`,
    fsck1.output,
  );
  report.set(
    'pushes1',
    hosts.git.pushes.map((p) => ({ packBytes: p.packBytes, objects: p.objects })),
  );
  report.set('github1', {
    restCalls: hosts.github.restCalls,
    pagesPolls: hosts.github.pagesPolls,
    blobCreates: hosts.github.blobCreates,
  });
  report.check(hosts.github.blobCreates === 0, '2: 0 chamadas à API de blobs (o envio é um pack git)');
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  const og = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
  const robots = /<meta[^>]+name="robots"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
  const liveHtml = await (await fetch(`${hosts.live.url.replace(/\/$/, '')}/index.html`)).text();
  report.check(
    !!og && og.startsWith(hosts.siteUrl) && robots === 'noindex,nofollow' && liveHtml === html,
    '2: index.html publicado com og:image ABSOLUTO no endereço lembrado e noindex (o do "no ar" = o local)',
    { og, robots },
  );
  hosts.github.resetCounters();

  // ---------------------------------------------------------------------------------------------------------------
  // 3. editar 1 texto → Publicar (Enter e Ctrl+B não publicam) → de novo → só o que mudou
  // ---------------------------------------------------------------------------------------------------------------
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });
  const tgt = await st<{ slide: string; text: string } | null>(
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
  if (!tgt) throw new Error('nenhuma caixa de texto para editar');
  report.set('edited', tgt);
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
  await page.keyboard.type(MARK);
  await page.keyboard.press('Escape');
  const edited = await st<string>(
    page,
    '(s, a) => (s.doc.slides[a.slide].objects.find((o) => o.id === a.text)?.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\\n")',
    tgt,
  );
  report.check(edited.includes(MARK.trim()), `3: texto editado no slide ${tgt.slide} (${tgt.text})`, edited.slice(-80));
  // o salvamento automático (diário: 3 s ocioso) não publica
  const pushesBefore = hosts.git.pushes.length;
  await page.waitForTimeout(4500);
  report.check(
    hosts.git.pushes.length === pushesBefore && (await page.getByTestId('publish-dialog').count()) === 0,
    '3: o salvamento automático (diário, 3 s ocioso) não abre nem envia nada',
  );
  // Publicar → resumo; Enter (foco em Cancelar) NÃO publica; Ctrl+B (Salvar) também não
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
    '3: Enter na confirmação = Cancelar (foco nele); Ctrl+B depois: nada enviado',
    { focus2, afterEnter, pushes: hosts.git.pushes.length - pushesBefore },
  );
  // fechar e reabrir a janela não publica
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });
  await runBySearch(page, 'publicar em', 'Publicar em…', []);
  await page.getByTestId('publish-dialog').waitFor();
  await page.waitForTimeout(1000);
  const reopened = (await publishState(page)).phase;
  report.check(
    reopened === 'idle' && hosts.git.pushes.length === pushesBefore,
    '3: fechar e reabrir a janela não publica (fase "idle", nada enviado)',
    reopened,
  );
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });
  // agora sim: Publicar → Publicar agora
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
      // o que o critério permite: o(s) pedaço(s) mudado(s) + build.json + retained.json, comprimidos como o git envia
      for (const p of changedPaths)
        if (/^game\/(chapters\/.+\.json|build\.json|retained\.json)$/.test(p))
          bound += deflateSync(readFileSync(join(snap.result?.outDir ?? outDir, ...p.split('/'))), { level: 6 }).length;
      await page.screenshot({ path: join(D2_OUT, 'publish-3-confirm-edit.png') });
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
  report.set('round2', { ...r2, changedPaths, bound, limit, pack2, files2, bytesOnWire: s2.bytesOnWire });
  report.set('stages2', stagesOf(r2));
  report.check(
    r2.phase === 'live',
    `3: a 2ª publicação "No ar ✓" (${(r2.totalMs / 1000).toFixed(1)} s; resumo ${(r2.toConfirmMs / 1000).toFixed(1)} s — ${stageText(r2)})`,
  );
  report.check(
    r2.stayedOpen && hosts.git.pushes.length === pushesBefore + 1,
    '3: DUPLO clique em "Publicar agora": a janela continua aberta até o "No ar ✓" e sai 1 envio só',
    { stayedOpen: r2.stayedOpen, pushes: hosts.git.pushes.length - pushesBefore },
  );
  report.check(
    touched <= 5 && touched >= 1,
    `3: o resumo diz ${files2.new} novo(s), ${files2.changed} alterado(s), ${files2.removed} removido(s) (≤ 5)`,
    changedPaths,
  );
  report.check(
    (s2.bytesOnWire ?? Infinity) <= limit && pack2 <= limit,
    `3: bytes na rede ${s2.bytesOnWire} (resumo) e ${pack2} (pack recebido) ≤ pedaço + build.json + retained.json comprimidos (${bound}) + 10 KB`,
  );
  const commits2 = await hosts.git.commitCount();
  const remote2 = await remoteBlobs(hosts.git);
  const local2 = siteBlobs(r2.result?.outDir ?? outDir);
  const diff2 = [...local2].filter(([p, sha]) => !isExcludedFromBranch(p) && remote2.get(p) !== sha).map(([p]) => p);
  report.check(
    commits2 === 1 && diff2.length === 0,
    '3: o repositório tem o site novo (hashes) e continua com 1 commit (só a versão atual)',
    { commits2, diff2: diff2.slice(0, 10) },
  );
  await dialogText(page);
  await page.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.getByTestId('publish-dialog').waitFor({ state: 'detached' });

  // ---------------------------------------------------------------------------------------------------------------
  // 4. Jogar no Celular → Versão publicada; Contas de publicação
  // ---------------------------------------------------------------------------------------------------------------
  await runBySearch(page, 'celular', 'Jogar no Celular', []);
  const pub = page.getByTestId('phone-published');
  await pub.waitFor({ timeout: 30_000 });
  const pubText = await pub.innerText();
  await pub.getByRole('button', { name: 'Mostrar o QR da versão publicada' }).click();
  const pubQr = pub.getByTestId('phone-published-qr');
  await pubQr.waitFor();
  const pubSrc = decodeURIComponent(
    ((await pubQr.getAttribute('src')) ?? '').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''),
  );
  report.check(
    (await pub.getAttribute('data-url')) === hosts.siteUrl &&
      /Versão publicada \(de \d\d\/\d\d\/\d{4}\)/.test(pubText) &&
      pubSrc === qrWant,
    '4: Jogar no Celular mostra "Versão publicada (de <data>)" com o QR do endereço (mesmo SVG)',
    pubText,
  );
  await page.screenshot({ path: join(D2_OUT, 'publish-4-phone.png') });
  await runBySearch(page, 'celular', 'Jogar no Celular', []);
  await runBySearch(page, 'contas', 'Contas de publicação', []);
  const acc = page.getByTestId('deploy-accounts-dialog');
  await acc.waitFor();
  const line = acc.getByTestId('deploy-account').first();
  await line.waitFor();
  const accText = await line.innerText();
  report.check(
    (await line.getAttribute('data-account')) === `github:${hosts.owner}/${hosts.repo}` &&
      /vence em \d+ dias/.test(accText),
    '4: Contas de publicação lista a conta deste PC com a validade',
    accText,
  );
  dialogTexts.push(await acc.innerText());
  await acc.getByRole('button', { name: 'Fechar' }).click();
  await acc.waitFor({ state: 'detached' });

  // ---------------------------------------------------------------------------------------------------------------
  // 4b. (W15, G6) Publicar ▾ na faixa; janelas EMPILHADAS (Publicar → Contas de publicação → voltar); Arquivo › Contas
  // ---------------------------------------------------------------------------------------------------------------
  {
    const pushesBefore = hosts.git.pushes.length;
    const headBefore = await hosts.git.head();
    await page.getByRole('tab', { name: 'Jogo' }).click();
    const ribbonEl = page.getByTestId('ribbon');
    await ribbonEl.getByRole('button', { name: 'Mais opções de Publicar' }).click();
    const menu = page.getByRole('menu');
    await menu.waitFor();
    const items = await menu.getByRole('menuitem').allInnerTexts();
    const ghItem = menu.locator('[data-destination="github-pages"]');
    report.check(
      items.length === 7 &&
        /^Contas de publicação/.test(items.at(-1) ?? '') &&
        (await ghItem.locator('svg').count()) > 0,
      '4b: Publicar ▾ (seta) = os 6 destinos (o lembrado marcado: GitHub Pages) + "Contas de publicação…"',
      items.map((t) => t.split('\n')[0]),
    );
    await page.screenshot({ path: join(D2_OUT, 'publish-4b-menu.png') });
    await ghItem.click();
    const pubDialog = page.getByTestId('publish-dialog');
    await pubDialog.waitFor();
    await page.waitForTimeout(500);
    report.check(
      (await pubDialog.getAttribute('data-phase')) === 'idle' &&
        (await page.getByTestId('deploy-destination').getAttribute('data-destination')) === 'gh',
      '4b: escolher "No GitHub Pages" abre a janela NELE, parada (nada gerado nem enviado)',
    );
    const hiddenOf = (testId: string): Promise<boolean | null> =>
      page.evaluate((id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        return el ? !!el.closest('[aria-hidden="true"]') : null;
      }, testId);
    for (const how of ['Esc', 'Fechar'] as const) {
      await page.getByTestId('deploy-accounts-link').click();
      const top = page.getByRole('dialog', { name: 'Contas de publicação' });
      await top.waitFor();
      if (how === 'Esc') await page.keyboard.press('Escape');
      else await top.getByRole('button', { name: 'Fechar' }).click();
      await top.waitFor({ state: 'detached' });
      await page.waitForTimeout(300);
      const after = {
        publishHidden: await hiddenOf('publish-dialog'),
        publishByRole: await page.getByRole('dialog', { name: 'Publicar' }).count(),
        focusOnLink: await page.evaluate(
          () => (document.activeElement as HTMLElement | null)?.dataset['testid'] === 'deploy-accounts-link',
        ),
      };
      report.check(
        after.publishHidden === false && after.publishByRole === 1 && after.focusOnLink,
        `4b: janelas EMPILHADAS — ${how} nas Contas volta ao Publicar (acessível, sem aria-hidden, foco no link)`,
        after,
      );
    }
    await page.keyboard.press('Escape');
    await pubDialog.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined);
    report.check(
      (await pubDialog.count()) === 0 &&
        hosts.git.pushes.length === pushesBefore &&
        (await hosts.git.head()) === headBefore,
      '4b: o Esc seguinte fecha o Publicar; nada foi enviado pelo menu nem pelas janelas',
    );
    // o FOCO quando a janela troca de fase sem fechar (W15, correção final da T2 — achado do verificador: a
    // configuração abria com o foco no <body> e o Esc não fechava)
    const arrow = ribbonEl.getByRole('button', { name: 'Mais opções de Publicar' });
    const focusIn = (testId: string): Promise<boolean> =>
      page.evaluate((id) => !!document.activeElement?.closest(`[data-testid="${id}"]`), testId);
    const escClosesNow = async (): Promise<boolean> => {
      await page.keyboard.press('Escape');
      await pubDialog.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined);
      return (await pubDialog.count()) === 0;
    };
    /** Desce no menu aberto até o item cujo `attr` vale `want` e o escolhe (Enter). */
    const pickByKeyboard = async (attr: string, want: string): Promise<void> => {
      await page.getByRole('menu').waitFor();
      for (let i = 0; i < 8; i++) {
        if ((await page.evaluate((a) => document.activeElement?.getAttribute(a), attr)) === want) break;
        await page.keyboard.press('ArrowDown');
      }
      await page.keyboard.press('Enter');
    };
    // Publicar ▾ › No Cloudflare (sem configuração) SÓ PELO TECLADO: seta → Enter → ↓ → Enter
    await arrow.focus();
    await page.keyboard.press('Enter');
    await pickByKeyboard('data-destination', 'cloudflare-workers');
    await pubDialog.waitFor();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="publish-dialog"]')?.getAttribute('data-phase') === 'setup',
    );
    await page.waitForTimeout(500);
    const setupFocus = { inDialog: await focusIn('publish-dialog'), phase: await pubDialog.getAttribute('data-phase') };
    const setupEsc = await escClosesNow();
    report.check(
      setupFocus.inDialog && setupFocus.phase === 'setup' && setupEsc,
      '4b: Publicar ▾ › No Cloudflare pelo teclado abre a configuração com o foco DENTRO da janela e o Esc fecha',
      { ...setupFocus, setupEsc },
    );
    // dentro da janela: Mudar destino ▾ › No Cloudflare pelo teclado (a barra com o foco sai da tela)
    await arrow.click();
    await page.locator('[role="menuitem"][data-destination="github-pages"]').click();
    await pubDialog.waitFor();
    await page.waitForTimeout(500);
    await pubDialog.getByRole('button', { name: 'Mudar destino' }).focus();
    await page.keyboard.press('Enter');
    await pickByKeyboard('data-testid', 'deploy-choose-cloudflare-workers');
    await page.waitForFunction(
      () => document.querySelector('[data-testid="publish-dialog"]')?.getAttribute('data-phase') === 'setup',
    );
    await page.waitForTimeout(500);
    const changeFocus = await focusIn('publish-dialog');
    const changeEsc = await escClosesNow();
    report.check(
      changeFocus && changeEsc,
      '4b: Mudar destino ▾ › No Cloudflare (teclado) mantém o foco na janela e o Esc fecha',
      { changeFocus, changeEsc },
    );
    // Publicar ▾ › Contas de publicação… → Fechar: o foco volta à SETA (o item do menu sumiu)
    await arrow.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Contas de publicação…' }).click();
    const accMenu = page.getByTestId('deploy-accounts-dialog');
    await accMenu.waitFor();
    await accMenu.getByRole('button', { name: 'Fechar' }).click();
    await accMenu.waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    const backTo = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);
    report.check(
      backTo === 'Mais opções de Publicar' &&
        hosts.git.pushes.length === pushesBefore &&
        (await hosts.git.head()) === headBefore,
      '4b: Contas de publicação… pelo menu → Fechar devolve o foco à seta "Publicar ▾"; nada enviado',
      backTo,
    );
    // Arquivo › Contas de publicação (página do Backstage — ponto *.backstage.tsx)
    await page.getByTestId('file-tab').click();
    await page.getByTestId('backstage-page-deploy.accounts').click();
    const accPage = page.getByTestId('backstage-content-deploy.accounts');
    await accPage.waitFor();
    const pageLine = accPage.getByTestId('deploy-account').first();
    await pageLine.waitFor();
    const pageText = await pageLine.innerText();
    report.check(
      (await pageLine.getAttribute('data-account')) === `github:${hosts.owner}/${hosts.repo}` &&
        /vence em \d+ dias/.test(pageText),
      '4b: Arquivo › Contas de publicação (página) lista a conta deste PC com a validade',
      pageText,
    );
    dialogTexts.push(await accPage.innerText());
    await page.screenshot({ path: join(D2_OUT, 'publish-4b-backstage.png') });
    await page.getByRole('button', { name: 'Voltar ao projeto' }).click();
    await page.getByTestId('editor-shell').waitFor();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // 5. canário em todo lugar
  // ---------------------------------------------------------------------------------------------------------------
  const storage = await browserStorageText(page);
  report.set('browserStorage', storage.parts);
  const where: Record<string, number> = {
    navegador: canaryHits(storage.text),
    respostas: canaryHits(bodies.join('\n')),
    logsDoServidor: canaryHits(serverLogs.join('\n')),
    logDoProcesso: canaryHits(processLog.join('\n')),
    projeto: scanTreeForCanary(projectDir).length,
    site: scanTreeForCanary(outDir).length,
    cofre: scanTreeForCanary(vault).length,
    objetosGit: canaryHits(await hosts.git.allObjectsContent()),
  };
  for (const sub of ['published', 'sections'])
    if (existsSync(join(cacheDir, 'assets', sub)))
      where[`cache/${sub}`] = scanTreeForCanary(join(cacheDir, 'assets', sub)).length;
  if (existsSync(join(cacheDir, 'editor'))) where['cache/editor'] = scanTreeForCanary(join(cacheDir, 'editor')).length;
  report.set('canary', where);
  report.check(
    Object.values(where).every((n) => n === 0),
    `5: canário 0 em ${Object.keys(where).length} lugares (navegador: DOM, campos, localStorage, sessionStorage, IndexedDB, cookies)`,
    where,
  );
  report.check(
    existsSync(join(projectDir, 'publish.json')) && dirSize(vault).files >= 1,
    '5: o token foi para o cofre (DPAPI, pasta de teste) e o publish.json só tem o destino',
    dirSize(vault),
  );
  const secret = await secretFieldHits(page);
  report.check(
    secret.length === 0,
    '5: nunca houve input[type=password] nem <form> em volta do campo do token',
    secret,
  );

  // ---------------------------------------------------------------------------------------------------------------
  // 6. o site publicado no Android emulado (toque)
  // ---------------------------------------------------------------------------------------------------------------
  // o que está NO REPOSITÓRIO (a árvore da cabeça), servido como o GitHub Pages serve: num subcaminho (`/<repo>/`),
  // com os tipos certos (o "no ar" falso do @vnbobo/deploy manda `Content-Type` desde a W15 — pedido 4 da D2 —, mas
  // na raiz; o subcaminho é o que o Pages faz)
  const served = join(work, 'no-ar');
  const exported = await exportRemoteTree(hosts.git, served);
  const { serveStatic } = await import('@vnbobo/cli/site');
  const pages = await serveStatic(served, { port: 0, host: '127.0.0.1', base: `/${hosts.repo}/` });
  cleanups.push(() => pages.close());
  report.set('servedFromRepo', { files: exported, url: pages.url });
  const site = await openSite(browser, pages.url, true);
  try {
    // o caminho do jogador: "Toque para jogar" → tela de título → "Novo jogo" (toques de verdade)
    const tapAction = async (action: string): Promise<void> => {
      const box = await site.page.locator(`[data-nv-action="${action}"]`).first().boundingBox({ timeout: 60_000 });
      if (!box) throw new Error(`sem [data-nv-action="${action}"]`);
      await site.tap(box.x + box.width / 2, box.y + box.height / 2);
    };
    const screenIs = (want: string): Promise<unknown> =>
      site.page.waitForFunction(
        (w) => (window as unknown as { __vnbobo: { screen?(): string } }).__vnbobo.screen?.() === w,
        want,
        { timeout: 60_000 },
      );
    await tapAction('tap-to-play');
    await screenIs('title');
    await tapAction('new-game');
    const t0 = Date.now();
    let slide: string | null = null;
    while (Date.now() - t0 < 60_000 && !(slide = await site.slide())) await site.page.waitForTimeout(100);
    await site.page.screenshot({ path: join(D2_OUT, 'publish-6-android.png') });
    const errs = await site.errors();
    report.check(
      !!slide && errs.length === 0 && site.problems.length === 0,
      `6: o site do repositório (${exported} arquivos, num subcaminho como o Pages) jogado no Android 800 × 360 com toque: Toque para jogar → Novo jogo → ${slide}`,
      [...errs, ...site.problems],
    );
  } finally {
    await site.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // 7. texto interno, erros, pedidos para fora
  // ---------------------------------------------------------------------------------------------------------------
  const internal = internalTextIn(dialogTexts.join('\n'));
  report.check(internal.length === 0, '7: nada de número de tarefa nem caminho de documento nas janelas', internal);
  const realProblems = problems.filter((p) => !OPTIONAL_404.test(p));
  report.check(realProblems.length === 0, '7: 0 erros de console/HTTP no editor', realProblems);
  report.check(external.length === 0, '7: nenhum pedido para fora do PC', external);
  await context.close();
} catch (e) {
  report.check(false, 'roteiro parou', (e as Error).stack ?? String(e));
} finally {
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
console.log(`\n${report.ok ? 'VERDE' : 'VERMELHO'} — ${path}`);
process.exit(report.ok ? 0 : 1);
