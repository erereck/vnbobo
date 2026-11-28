/**
 * Cenário do E13 (Verificar e Publicar) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO do editor
 * (`e2e/support.ts`), com uma CÓPIA do SUB (raiz `local`) e um projeto SINTÉTICO de exemplo (a fixture
 * `minimal` com um link quebrado de PROPÓSITO, na raiz `fixture` de uma pasta temporária):
 *
 * 1. **Verificar no SUB inteiro < 3 s sem travar a interface** (PLANO_F4 E13): Jogo › Verificar Jogo em 3
 *    páginas novas (mediana; a 1ª verificação de cada página manda os 2.473 slides ao Worker) — tempo
 *    DENTRO da página do clique ao resultado, Long Tasks e intervalos de quadro (rAF) durante a verificação,
 *    carga da máquina; confirma que rodou no Worker e que os números batem com o `vnbobo verify`;
 * 2. **um link morto criado de propósito aparece e o clique leva ao objeto**: no exemplo, o grupo
 *    "Links quebrados" (aviso) e o clique → slide ativo + objeto selecionado no palco (print);
 * 3. **Publicar** pela faixa: passos e log chegando aos poucos, o link quebrado AVISA e não bloqueia
 *    (fora da versão publicada), o resultado confere arquivos/tamanhos contra os limites de cada
 *    hospedagem (print), **Testar no navegador** abre o site servido por servidor estático e o jogo roda
 *    no Edge (desktop) e no Android emulado 800×360 com toque (Toque para jogar → slide inicial → toque
 *    no botão → slide seguinte; 0 erros);
 * 4. **Exportar .zip** → descompactado numa pasta nova tem os MESMOS bytes do site e abre igual
 *    (servidor estático, Android 800×360, mesmos passos);
 * 5. nenhum erro de console/HTTP no editor; nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/E13-publish.ts [--headed] [--runs 3] [--ecoqos]` (sem `local/`, pula o passo 1).
 * Saída: `local/.cache/editor/E13/` (prints e `E13.json`).
 */
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { cpus, freemem, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';
import { serveStatic } from '@vnbobo/cli';
import { chromium, type Browser, type Page } from 'playwright-core';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const runsArg = args.indexOf('--runs');
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
/** Meta do PLANO_F4 (E13): Verificar no SUB inteiro < 3 s — vale para a máquina OCIOSA (EDITOR §6). */
const META_MS = 3000;
/**
 * Limite FOLGADO (PLANO_F4 §1.13) com a máquina ocupada (outros agentes com builds/testes/Edge; medido: o
 * MESMO verificador no Worker foi de 0,46 s a 4,2 s conforme a carga e a RAM livre): acima da meta e abaixo
 * dele = "inconclusivo" (registrado com a carga), não reprovação.
 */
const GATE_MS = 10_000;
const BUSY_PCT = 70;
const BUSY_FREE_GB = 1.5;
/** "Sem travar a interface": nenhuma tarefa longa da PÁGINA passa disto durante a verificação. */
const MAX_TASK_MS = 200;
const hasSub = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const outDir = outDirFor('E13');
const summary: Record<string, unknown> = { date: new Date().toISOString() };
const problems: string[] = [];
const round = (n: number): number => Math.round(n * 10) / 10;
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] as number) : NaN;
};
const p95 = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] as number) : NaN;
};

type CpuTimes = ReturnType<typeof cpus>[number]['times'][];
const cpuSnapshot = (): CpuTimes => cpus().map((c) => c.times);

/** Carga da CPU da máquina (%) entre duas amostras (outros agentes rodam em paralelo). */
function loadBetween(a: CpuTimes, b: CpuTimes): number {
  let idle = 0;
  let total = 0;
  b.forEach((t, i) => {
    const s = a[i] as typeof t;
    const sum = (x: typeof t): number => x.user + x.nice + x.sys + x.idle + x.irq;
    idle += t.idle - s.idle;
    total += sum(t) - sum(s);
  });
  return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
}

async function machineLoad(): Promise<number> {
  const a = cpuSnapshot();
  await new Promise((r) => setTimeout(r, 1000));
  return loadBetween(a, cpuSnapshot());
}

// ---------------------------------------------------------------------------
// Projetos: cópia do SUB (raiz local) + exemplo sintético com link quebrado (raiz fixture)
// ---------------------------------------------------------------------------

const copy = hasSub ? copyLocalProject('subteste') : null;
const localRoot = copy ? (copy.server.roots?.local as string) : mkdtempSync(join(tmpdir(), 'vnbobo-e13-local-'));
const fixtures = mkdtempSync(join(tmpdir(), 'vnbobo-e13-fixtures-'));
const DEMO = join(fixtures, 'demo');
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), DEMO, { recursive: true });
{
  // o link quebrado: o logo do slide inicial passa a levar a um slide que não existe
  const file = join(DEMO, 'chapters', 'demo', 'main.json');
  const sec = JSON.parse(readFileSync(file, 'utf8')) as {
    slides: { id: string; objects: { id: string; on?: unknown }[] }[];
  };
  sec.slides[0]!.objects.find((o) => o.id === 'demo.s256/2')!.on = { click: [{ do: 'goto', slide: 'demo.s999' }] };
  writeFileSync(file, JSON.stringify(sec, null, 2));
}
const sitesDir = join(dirname(localRoot), `${localRoot.split(/[\\/]/).pop()} - publicados`);

const editor = await startEditor({
  build: true,
  server: {
    roots: { local: localRoot, fixture: fixtures },
    ...(copy ? { assetRoots: copy.server.assetRoots ?? {} } : {}),
  },
});
summary['buildMs'] = round(editor.buildMs ?? 0);
/**
 * EcoQoS: o Edge disparado por script (sem janela em primeiro plano) põe os processos dele no "modo de eficiência"
 * do Windows — num i5-12450H (4 núcleos P + 4 E) o Worker do Verificar vai para os núcleos E: medido com a MESMA
 * carga (34–52 %), Worker 2,2–4,3 s com o EcoQoS × 0,45–1,05 s sem. O editor na tela do usuário fica em primeiro
 * plano (sem o rebaixamento), então o padrão aqui é SEM EcoQoS; `--ecoqos` reproduz a medida rebaixada.
 */
const NO_ECOQOS = !args.includes('--ecoqos');
/** Texto de desenvolvedor que não pode aparecer nos achados do painel (o mesmo de `test/verify-engine.test.ts`). */
const JARGON =
  /DECISOES|runtime|\bui\b|onExit|onEnter|tapAnywhere|visibleWhen|input\.confirm|`|\$\.|\bgoto\b|\bcall\b|npm run|patches\//;
const browser: Browser = NO_ECOQOS
  ? await chromium.launch({
      channel: 'msedge',
      headless: !HEADED,
      args: ['--disable-features=UseEcoQoSForBackgroundProcess'],
    })
  : await launchEdge({ headed: HEADED });
summary['edgeLaunch'] = NO_ECOQOS ? 'Edge sem EcoQoS (padrão do E13)' : 'launchEdge (com EcoQoS: --ecoqos)';
const foreign: string[] = [];
const cleanups: (() => void | Promise<void>)[] = [];

interface Hook {
  __vnboboEditor: {
    store: {
      getState(): { view: { ext: Record<string, unknown> }; selection: { slide: string | null; objects: string[] } };
    };
  };
}

async function openEditor(project: string): Promise<{ page: Page; problems: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const probs = watchProblems(page);
  await page.goto(`${editor.base}?project=${project}`);
  const opened = await waitOpened(page, 180_000);
  if (!opened.ok) problems.push(`abrir ${project}: ${opened.errors.join('; ')}`);
  return { page, problems: probs };
}

async function clickRibbon(page: Page, command: string): Promise<void> {
  await page.getByRole('tab', { name: 'Jogo' }).click();
  await page.locator(`button[data-command="${command}"]`).first().click();
}

try {
  summary['buildScan'] = scanBuild(editor.outDir ?? '');
  if ((summary['buildScan'] as string[]).length) problems.push(`texto interno no build: ${summary['buildScan']}`);

  // -------------------------------------------------------------------------
  // 1. Verificar no SUB inteiro
  // -------------------------------------------------------------------------
  if (hasSub) {
    const runs: Record<string, unknown>[] = [];
    const loads: number[] = [];
    const duringLoads: number[] = [];
    const rams: number[] = [];
    for (let r = 0; r < RUNS; r++) {
      loads.push(await machineLoad());
      rams.push(round(freemem() / 1e9));
      const { page, problems: probs } = await openEditor('local/subteste');
      await page.getByRole('tab', { name: 'Jogo' }).click();
      await page.locator('button[data-command="game.verify"]').first().waitFor();
      const cpu0 = cpuSnapshot();
      const m = await page.evaluate(async () => {
        const w = window as unknown as Hook & { __e13long: number[] };
        w.__e13long = [];
        const obs = new PerformanceObserver((l) => {
          for (const e of l.getEntries()) w.__e13long.push(e.duration);
        });
        obs.observe({ type: 'longtask' });
        const frames: number[] = [];
        let last = performance.now();
        let running = true;
        const loop = (t: number): void => {
          frames.push(t - last);
          last = t;
          if (running) requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
        const btn = document.querySelector<HTMLButtonElement>('button[data-command="game.verify"]')!;
        const t0 = performance.now();
        btn.click();
        const store = w.__vnboboEditor.store;
        const v = await new Promise<Record<string, unknown>>((done) => {
          const check = (): void => {
            const x = store.getState().view.ext['verify'] as Record<string, unknown> | undefined;
            if (x && (x['status'] === 'done' || x['status'] === 'failed')) done(x);
            else setTimeout(check, 5);
          };
          check();
        });
        const ms = performance.now() - t0;
        running = false;
        obs.disconnect();
        return {
          ms,
          status: v['status'],
          message: v['message'],
          counts: v['counts'],
          stats: v['stats'],
          engineMs: v['engineMs'],
          slides: v['slides'],
          loose: (v['loose'] as unknown[]).length,
          messages: ((v['findings'] as { message: string }[] | undefined) ?? []).map((f) => f.message),
          frames: frames.slice(1),
          long: w.__e13long,
        };
      });
      // carga da máquina DURANTE a verificação (inclui o próprio Worker: 1 núcleo = 100/núcleos %)
      const during = loadBetween(cpu0, cpuSnapshot());
      duringLoads.push(during);
      // 2ª verificação na mesma página (incremental: nada mudou → só o "run")
      const again = await page.evaluate(async () => {
        const w = window as unknown as Hook;
        const store = w.__vnboboEditor.store;
        const before = store.getState().view.ext['verify'];
        const t0 = performance.now();
        document.querySelector<HTMLButtonElement>('[data-testid="verify-run"]')!.click();
        await new Promise<void>((done) => {
          const check = (): void => {
            const x = store.getState().view.ext['verify'] as Record<string, unknown>;
            if (x !== before && x['status'] === 'done') done();
            else setTimeout(check, 5);
          };
          check();
        });
        return performance.now() - t0;
      });
      const runEnabled = await page.locator('[data-testid="verify-run"]').isEnabled();
      if (!runEnabled) problems.push('"Verificar de novo" ficou desabilitado depois da verificação');
      if (r === 0) await page.screenshot({ path: join(outDir, 'E13-1-verify-sub.png') });
      const long = m.long as number[];
      const frames = m.frames as number[];
      runs.push({
        machineLoadDuringPct: duringLoads.at(-1),
        ms: round(m.ms as number),
        again: round(again),
        status: m.status,
        counts: m.counts,
        stats: m.stats,
        engineMs: round((m.engineMs as number) ?? 0),
        slides: m.slides,
        looseRelativeLinks: m.loose,
        jargonFindings: (m.messages as string[]).filter((t) => JARGON.test(t)).length,
        longTasks: long.length,
        longestTask: round(Math.max(0, ...long)),
        frameP95: round(p95(frames)),
        frameMax: round(Math.max(0, ...frames)),
      });
      if (m.status !== 'done') problems.push(`Verificar no SUB: ${String(m.message)}`);
      // os achados do painel em pt-BR para quem não programa (nada do texto cru do verificador)
      const jargon = (m.messages as string[]).filter((t) => JARGON.test(t));
      if (jargon.length) problems.push(`${jargon.length} achado(s) do SUB com texto de desenvolvedor: ${jargon[0]}`);
      if (Math.max(0, ...long) >= MAX_TASK_MS)
        problems.push(`Verificar no SUB travou a página: tarefa longa de ${round(Math.max(...long))} ms`);
      if (!(m.stats as { worker?: boolean } | null)?.worker) problems.push('Verificar no SUB não rodou no Worker');
      foreign.push(...probs);
      await page.close();
    }
    const ms = median(runs.map((x) => x.ms as number));
    // a carga que vale é a DURANTE a verificação (a de antes não diz o que a máquina fazia no meio)
    const load = Math.max(median(loads), median(duringLoads));
    const ram = median(rams);
    const busy = load >= BUSY_PCT || ram < BUSY_FREE_GB;
    const cond = `carga mediana ${load} %, RAM livre ${ram} GB`;
    const verdict =
      ms < META_MS
        ? `meta cumprida: mediana ${ms} ms < ${META_MS} ms (${cond})`
        : busy && ms < GATE_MS
          ? `INCONCLUSIVO: mediana ${ms} ms com a máquina ocupada (${cond}; meta < ${META_MS} ms vale ociosa)`
          : `meta NÃO cumprida: mediana ${ms} ms (${cond})`;
    summary['verifySub'] = {
      runs,
      medianMs: ms,
      machineLoadBeforePct: loads,
      machineLoadDuringPct: duringLoads,
      cores: cpus().length,
      freeRamGb: rams,
      verdict,
    };
    if (!(ms < META_MS) && !(busy && ms < GATE_MS)) problems.push(`Verificar no SUB: ${verdict}`);
  } else summary['verifySub'] = 'sem local/projects/subteste: pulado';

  // -------------------------------------------------------------------------
  // 2. link morto de propósito → aparece, o clique leva ao objeto
  // -------------------------------------------------------------------------
  const { page, problems: editorProblems } = await openEditor('fixture/demo');
  await clickRibbon(page, 'game.verify');
  const group = page.locator('[data-testid="verify-group-flow.deadLink"]');
  await group.waitFor({ timeout: 60_000 });
  const item = group.locator('[data-testid="verify-item"]').first();
  const itemText = (await item.textContent()) ?? '';
  await item.click();
  const sel = await page.evaluate(() => (window as unknown as Hook).__vnboboEditor.store.getState().selection);
  summary['deadLink'] = { item: itemText, selection: sel };
  if (sel.slide !== 'demo.s256' || sel.objects[0] !== 'demo.s256/2')
    problems.push(`clique no link quebrado: seleção ${JSON.stringify(sel)}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(outDir, 'E13-2-dead-link.png') });

  // -------------------------------------------------------------------------
  // 3. Publicar pela faixa
  // -------------------------------------------------------------------------
  const t0 = Date.now();
  await clickRibbon(page, 'game.publish');
  const dialog = page.locator('[data-testid="publish-dialog"]');
  await dialog.waitFor();
  // progresso em fluxo: amostra o estado enquanto publica
  const seen = new Set<string>();
  let logLines = 0;
  for (;;) {
    const v = await page.evaluate(
      () => (window as unknown as Hook).__vnboboEditor.store.getState().view.ext['publish'] as Record<string, unknown>,
    );
    if (v['step']) seen.add(String(v['step']));
    logLines = Math.max(logLines, (v['log'] as unknown[]).length);
    if (v['phase'] === 'done' || v['phase'] === 'refused' || v['phase'] === 'failed') break;
    if (Date.now() - t0 > 600_000) {
      problems.push('Publicar: mais de 10 min');
      break;
    }
    await page.waitForTimeout(100);
  }
  const pub = await page.evaluate(
    () => (window as unknown as Hook).__vnboboEditor.store.getState().view.ext['publish'] as Record<string, unknown>,
  );
  const result = pub['result'] as {
    outDir: string;
    files: { path: string; size: number }[];
    bytes: number;
    ms: number;
    neutralized: unknown[];
    notes: string[];
  } | null;
  const hosts = await page
    .locator('[data-testid^="publish-host-"]')
    .evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}:${e.getAttribute('data-status')}`));
  await dialog.screenshot({ path: join(outDir, 'E13-3-publish-result.png') });
  summary['publish'] = {
    phase: pub['phase'],
    wallMs: Date.now() - t0,
    stepsSeen: [...seen],
    done: pub['done'],
    logLines,
    outDir: result?.outDir,
    files: result?.files.length,
    bytes: result?.bytes,
    buildMs: result ? round(result.ms) : null,
    neutralized: result?.neutralized,
    notes: result?.notes,
    hosts,
    refusal: pub['refusal'],
    message: pub['message'],
  };
  if (pub['phase'] !== 'done' || !result)
    throw new Error(`Publicar não terminou: ${JSON.stringify(pub['refusal'] ?? pub['message'])}`);
  if (result.neutralized.length !== 1)
    problems.push(`link quebrado na versão publicada: ${JSON.stringify(result.neutralized)}`);
  if (seen.size < 3) problems.push(`progresso em fluxo: só ${[...seen].join(', ')}`);
  if (!hosts.length) problems.push('resultado sem a conferência das hospedagens');
  cleanups.push(() => rmSync(sitesDir, { recursive: true, force: true }));

  /** Joga o site: Toque para jogar → slide inicial → toque no "Começar" → slide seguinte; 0 erros. */
  async function playSite(url: string, label: string, mobile: boolean): Promise<Record<string, unknown>> {
    const ctx = await browser.newContext(
      mobile
        ? { viewport: { width: 800, height: 360 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true }
        : { viewport: { width: 1280, height: 720 } },
    );
    const p = await ctx.newPage();
    const probs = watchProblems(p);
    const tStart = Date.now();
    await p.goto(url);
    await p.waitForFunction(
      () => (window as unknown as { __vnbobo?: { ready: Promise<void> } }).__vnbobo !== undefined,
    );
    await p.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
    const readyMs = Date.now() - tStart;
    const tap = async (x: number, y: number): Promise<void> => {
      if (mobile) await p.touchscreen.tap(x, y);
      else await p.mouse.click(x, y);
    };
    type H = {
      __vnbobo: {
        slide(): string | null;
        screen?(): string;
        objectPoint?(id: string): { x: number; y: number } | null;
      };
    };
    const screen0 = await p.evaluate(() => (window as unknown as H).__vnbobo.screen?.() ?? '?');
    const vp = p.viewportSize()!;
    await tap(vp.width / 2, vp.height / 2);
    // tela de título do player → "Novo jogo"
    await p.waitForFunction(() => (window as unknown as H).__vnbobo.screen?.() === 'title', null, { timeout: 30_000 });
    const box = await p.getByRole('button', { name: 'Novo jogo' }).boundingBox();
    if (!box) throw new Error(`${label}: sem o botão Novo jogo`);
    await tap(box.x + box.width / 2, box.y + box.height / 2);
    await p.waitForFunction(() => (window as unknown as H).__vnbobo.slide() === 'demo.s256', null, { timeout: 30_000 });
    const pt = await p.evaluate(() => (window as unknown as H).__vnbobo.objectPoint?.('demo.s256/3') ?? null);
    if (pt) await tap(pt.x, pt.y);
    await p.waitForFunction(() => (window as unknown as H).__vnbobo.slide() === 'demo.s257', null, { timeout: 30_000 });
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(outDir, `E13-4-${label}.png`) });
    const errors = await p.evaluate(() =>
      (window as unknown as { __vnbobo: { errors(): string[] } }).__vnbobo.errors(),
    );
    await ctx.close();
    if (probs.length || errors.length) problems.push(`${label}: ${[...probs, ...errors].join(' | ')}`);
    return { readyMs, screen0, reached: 'demo.s257', problems: probs, playerErrors: errors };
  }

  // Testar no navegador (servidor estático da CLI, aberto em outra aba)
  const ctxPages = page.context();
  const [tab] = await Promise.all([
    ctxPages.waitForEvent('page'),
    dialog.locator('[data-testid="publish-test"]').click(),
  ]);
  await tab.waitForLoadState();
  const siteUrl = tab.url();
  await tab.close();
  summary['testSite'] = {
    url: siteUrl,
    desktop: await playSite(siteUrl, 'site-desktop', false),
    android: await playSite(siteUrl, 'site-android-800x360', true),
  };

  // -------------------------------------------------------------------------
  // 4. Exportar .zip → abre igual
  // -------------------------------------------------------------------------
  await dialog.locator('[data-testid="publish-zip"]').click();
  await dialog.locator('[data-testid="publish-zip-done"]').waitFor({ timeout: 120_000 });
  const zip = (
    await page.evaluate(
      () => (window as unknown as Hook).__vnboboEditor.store.getState().view.ext['publish'] as Record<string, unknown>,
    )
  )['zip'] as { result: { path: string; bytes: number; files: number; ms: number } };
  const unz = mkdtempSync(join(tmpdir(), 'vnbobo-e13-unzip-'));
  cleanups.push(() => rmSync(unz, { recursive: true, force: true }));
  const entries = unzipSync(new Uint8Array(readFileSync(zip.result.path)));
  let same = 0;
  const diff: string[] = [];
  for (const [path, data] of Object.entries(entries)) {
    const abs = join(unz, ...path.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, data);
    const orig = join(result.outDir, ...path.split('/'));
    if (existsSync(orig) && readFileSync(orig).equals(Buffer.from(data))) same++;
    else diff.push(path);
  }
  const listed = (dir: string, rel = ''): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? listed(join(dir, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`],
    );
  const siteFiles = listed(result.outDir).sort();
  if (diff.length || same !== siteFiles.length)
    problems.push(`.zip ≠ site: ${same}/${siteFiles.length} iguais; diferentes ${diff.slice(0, 5).join(', ')}`);
  const unzServer = await serveStatic(unz, { port: 0, host: '127.0.0.1', base: '/demo/' });
  cleanups.push(() => unzServer.close());
  summary['zip'] = {
    path: zip.result.path,
    bytes: zip.result.bytes,
    sizeOnDisk: statSync(zip.result.path).size,
    files: zip.result.files,
    ms: round(zip.result.ms),
    identical: same,
    siteFiles: siteFiles.length,
    android: await playSite(unzServer.url, 'zip-android-800x360', true),
  };
  await page.screenshot({ path: join(outDir, 'E13-5-zip.png') });
  foreign.push(...editorProblems);
  await page.close();
} catch (e) {
  problems.push(`exceção: ${(e as Error).stack ?? String(e)}`);
} finally {
  for (const c of cleanups.reverse()) await c();
  await browser.close();
  await editor.close();
  copy?.cleanup();
  if (!copy) rmSync(localRoot, { recursive: true, force: true });
  rmSync(fixtures, { recursive: true, force: true });
}

// erros de console/HTTP do EDITOR (as páginas do site já entram em `problems`)
const editorErrors = [...new Set(foreign)];
summary['editorConsoleProblems'] = editorErrors;
if (editorErrors.length) problems.push(`editor: ${editorErrors.join(' | ')}`);
summary['problems'] = problems;
writeFileSync(join(outDir, 'E13.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`\nE13 FALHOU (${problems.length} problema(s)).`);
  process.exit(1);
}
console.log(`\nE13 OK. Prints em ${outDir}`);
// o "Testar no navegador" deixa o servidor estático da rota escutando (vive com o servidor do editor, que
// aqui é do próprio cenário): sem isto o processo não termina
process.exit(0);
