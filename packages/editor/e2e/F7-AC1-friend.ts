/**
 * ACEITAÇÃO DA F7 — (b) O CAMINHO DO AMIGO (`docs/PLANO_F7.md`, AC1 (b)) no MICROSOFT EDGE, com o PACOTE PORTÁTIL de
 * verdade (o zip do `npm run portatil`, EXTRAÍDO numa pasta temporária fora do repositório) rodando o servidor do
 * próprio pacote (`node\node.exe app\server.mjs`) com um PATH SEM Node e SEM Git, a pasta de projetos fora do
 * repositório e `VNBOBO_TEST=1` (nada de cofre nem rede de verdade):
 *
 * 1. Arquivo › Abrir › **Importar do PowerPoint…** o `.pptx` SINTÉTICO do gerador da I1 (cliques contados) → projeto
 *    aberto "em migração";
 * 2. **editar uma fala** (o texto do 1º slide) pela interface;
 * 3. **Publicar ▾ › Arquivo .zip** e **Publicar ▾ › Pacote para o itch.io** (configurar, resumo, Publicar agora →
 *    "pronto ✓"), cliques contados;
 * 4. o `.zip` extraído e servido por um servidor estático, jogado no Edge emulado (Android 800 × 360, TOQUES de verdade)
 *    do começo ao FIM do capítulo sintético (o botão "Seguir" de cada slide até o player voltar ao título), a fala
 *    editada no 1º slide, 0 erro de console/HTTP/jogo;
 * 5. o pacote do itch.io num `<iframe>` de OUTRA origem com o `sandbox` do itch: joga, recarrega a página e o save
 *    volta ("Continuar" leva ao mesmo slide);
 * 6. o original do JANTAR pelo caminho do CATÁLOGO (skipIf ausente), SÓ LEITURA (sha256 + data antes = depois):
 *    importar → editar uma fala → Arquivo .zip → o zip abre no Android emulado e começa o jogo, 0 erro;
 * 7. guardas (AC1 (d)): escrita "de fora" em TODAS as rotas do servidor do pacote = 403; 0 erros de console/HTTP no
 *    editor; nenhum pedido para fora do PC.
 *
 * Uso: `node packages/editor/e2e/F7-AC1-friend.ts [--headed] [--zip <VNbobo-portatil.zip>] [--no-jantar]`. Sem
 * `--zip`: `local/dist/vnbobo-editor/VNbobo-portatil.zip` (o do `npm run portatil`) ou, sem ele, um montado agora.
 * Resultado (privado): `local/.cache/editor/F7-AC1/friend-<data>.json` + prints.
 *
 * Dono: AC1 (F7).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { Browser, Locator, Page } from 'playwright-core';
import { generatePptx } from '../../importer/test/gen/pptx.ts';
import { loadCatalog } from '../../cli/src/catalog.ts';
import { portableNoticeProblems } from '../launcher/licenses.ts';
import { buildPortable } from '../launcher/package.ts';
import { ANDROID, OPTIONAL_404, clickThumb, installCounter, actionCount, st } from './E14-lib.ts';
import {
  AC1Report,
  AC1_OUT,
  enterGame,
  fileState,
  gameErrors,
  itchHost,
  playChapter,
  playerReady,
  probeGuards,
  screenOf,
  slideOf,
  tapObject,
  tapSelector,
  TITLE_BUTTON,
  unzipTo,
  waitScreen,
  zipEntries,
  type PlayerSurface,
} from './F7-AC1-lib.ts';
import { FOREGROUND_ARGS, REPO_ROOT, launchEdge, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const NO_JANTAR = args.includes('--no-jantar');
const arg = (n: string): string | undefined => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : undefined);
const report = new AC1Report('friend');
const work = mkdtempSync(join(tmpdir(), 'vnbobo-ac1-amigo-'));
const MARK = ' — fala editada pelo amigo';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let server: ChildProcess | null = null;
let serverOut = '';
const closers: (() => Promise<unknown> | unknown)[] = [];
const browser: Browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });

/** Clique contado pelo rótulo (o contador da página conta o `pointerdown`). */
async function click(l: Locator, log: string[], label: string): Promise<void> {
  log.push(label);
  await l.click();
}

/** Espera a janela do Publicar numa das fases. */
async function waitPhase(page: Page, phases: readonly string[], timeoutMs = 900_000): Promise<string> {
  const h = await page.waitForFunction(
    (want) => {
      const p = document.querySelector('[data-testid="publish-dialog"]')?.getAttribute('data-phase') ?? null;
      return p && want.includes(p) ? p : null;
    },
    phases,
    { timeout: timeoutMs, polling: 200 },
  );
  return (await h.jsonValue()) as string;
}

type Store = { getState(): Record<string, unknown> };
/** Mapa slide → objeto que leva ao PRÓXIMO slide (o "Seguir"), lido do documento aberto no editor (só leitura). */
async function followMap(
  page: Page,
  chapter: string | null,
): Promise<{ order: string[]; follow: Record<string, string>; onEnd: string }> {
  return st(
    page,
    `(s, ch) => {
      const chs = s.doc.project.chapters.filter((c) => !ch || c.id === ch);
      const onEnd = chs[0]?.onEnd ?? 'endShow';
      const order = [];
      const follow = {};
      const goesNext = (o) => (o.on?.click ?? []).some((a) => a && a.do === 'next');
      const walk = (objs, slide) => { for (const o of objs ?? []) { if (!follow[slide] && goesNext(o)) follow[slide] = o.id; if (o.children) walk(o.children, slide); } };
      for (const c of chs) for (const id of c.sections.flatMap((x) => x.slides)) {
        const slide = s.doc.slides[id];
        if (!slide || slide.hidden) continue;
        order.push(id);
        walk(slide.objects, id);
      }
      return { order, follow, onEnd };
    }`,
    chapter,
  );
}

/** Importar do PowerPoint pela tela inicial (Arquivo › Abrir › Importar do PowerPoint…). */
async function importPptx(
  page: Page,
  file: string,
  opts: { title: string; chapter?: { title: string; code: string } },
): Promise<{ clicks: number; labels: string[]; ms: number; id: string; outcome: unknown }> {
  const labels: string[] = [];
  const a0 = await actionCount(page);
  const t0 = performance.now();
  await click(page.getByTestId('backstage-import'), labels, 'Importar do PowerPoint…');
  const chooser = page.waitForEvent('filechooser');
  await click(page.getByTestId('import-pick-files'), labels, 'Escolher arquivos…');
  await (await chooser).setFiles(file);
  await page.getByTestId('import-title').fill(opts.title);
  if (opts.chapter) {
    const row = page.getByTestId('import-chapter-0');
    await row.getByLabel('Título do capítulo').fill(opts.chapter.title);
    await row.getByLabel('Código do capítulo').fill(opts.chapter.code);
  }
  const id = await page.getByTestId('import-id').inputValue();
  await click(page.getByTestId('import-start'), labels, 'Importar');
  await page.waitForFunction(
    (pid) =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: { id: string } } | null } } } }
      ).__vnboboEditor.store.getState().doc?.project.id === pid,
    id,
    { timeout: 900_000 },
  );
  await page.getByTestId('import-report').waitFor({ timeout: 120_000 });
  const ms = Math.round(performance.now() - t0);
  const a1 = await actionCount(page);
  const outcome = await page.evaluate(() => {
    const w = window as unknown as { __vnboboImport?: { state(): { outcome: Record<string, unknown> | null } } };
    const o = w.__vnboboImport?.state().outcome;
    return o ? { ms: o['ms'], workerMs: o['workerMs'], host: o['host'] } : null;
  });
  return { clicks: a1.n - a0.n, labels, ms, id, outcome };
}

/** Edita (pela interface) o texto `objectId` do slide: duplo clique, fim do texto, digita, Esc. Devolve o texto. */
async function editText(page: Page, slide: string, objectId: string, mark: string): Promise<string> {
  await clickThumb(page, slide);
  const box = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${objectId}"]`).first().boundingBox();
  if (!box) throw new Error(`caixa ${objectId} fora do palco`);
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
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
    '(s, a) => (s.doc.slides[a.slide].objects.find((o) => o.id === a.id)?.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\\n")',
    { slide, id: objectId },
  );
}

/** A 1ª caixa de texto editável e livre (nada por cima) do slide. */
async function textTarget(page: Page, slide: string): Promise<string | null> {
  return st<string | null>(
    page,
    `(s, id) => {
      const slide = s.doc.slides[id];
      const plain = (o) => (o.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('');
      const all = slide.objects;
      const free = (o) => {
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        return all.slice(all.indexOf(o) + 1).every((u) => u.hidden || cx < u.x || cx > u.x + u.w || cy < u.y || cy > u.y + u.h);
      };
      const t = all.find((o) => !o.hidden && !o.locked && o.kind === 'shape' && plain(o).length >= 4 && o.w >= 80 && !(o.on?.click?.length) && free(o));
      return t ? t.id : null;
    }`,
    slide,
  );
}

/**
 * Publicar ▾ (seta da faixa) › `destination` → configurar (Salvar e gerar) → resumo → Publicar agora → pronto ✓.
 * Devolve os cliques, os tempos e o arquivo gerado.
 */
async function publishLocal(
  page: Page,
  destination: 'zip' | 'itch-zip',
): Promise<{
  clicks: number;
  labels: string[];
  toConfirmMs: number;
  sendMs: number;
  file: string;
  text: string;
  guide: boolean;
}> {
  const labels: string[] = [];
  const a0 = await actionCount(page);
  const tab = page.getByRole('tab', { name: 'Jogo' });
  let tabClicks = 0;
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
    tabClicks = 1;
  }
  const t0 = performance.now();
  await click(
    page.getByTestId('ribbon').getByRole('button', { name: 'Mais opções de Publicar' }),
    labels,
    'Publicar ▾',
  );
  await page.getByRole('menu').waitFor();
  await click(
    page.getByRole('menu').locator(`[data-destination="${destination}"]`),
    labels,
    destination === 'zip' ? 'Arquivo .zip' : 'Pacote para o itch.io',
  );
  const dialog = page.getByTestId('publish-dialog');
  await dialog.waitFor();
  await page.locator(`[data-testid="deploy-setup"][data-kind="${destination}"]`).waitFor({ timeout: 30_000 });
  await click(page.getByTestId('deploy-save-publish'), labels, 'Salvar e gerar');
  const phase = await waitPhase(page, ['confirm', 'failed', 'refused']);
  const toConfirmMs = Math.round(performance.now() - t0);
  if (phase !== 'confirm') {
    const t = await dialog.innerText().catch(() => '');
    throw new Error(`o Publicar parou em "${phase}": ${t.slice(0, 600)}`);
  }
  await page.screenshot({ path: join(AC1_OUT, `friend-${destination}-confirm.png`) });
  const t1 = performance.now();
  await click(dialog.getByRole('button', { name: 'Publicar agora' }), labels, 'Publicar agora');
  await page.locator('[data-testid="deploy-live"][data-local="1"]').waitFor({ timeout: 900_000 });
  const sendMs = Math.round(performance.now() - t1);
  const file = (await page.getByTestId('deploy-output').innerText()).trim();
  const text = await page.getByTestId('deploy-live').innerText();
  const guide = (await page.getByTestId('deploy-itch-guide').count()) > 0;
  await page.screenshot({ path: join(AC1_OUT, `friend-${destination}-done.png`) });
  const a1 = await actionCount(page);
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await dialog.waitFor({ state: 'detached' });
  return { clicks: a1.n - a0.n - tabClicks, labels, toConfirmMs, sendMs, file, text, guide };
}

/** Superfície do player numa página inteira (Android emulado). */
const pageSurface = (page: Page): PlayerSurface => ({
  frame: page,
  tap: (x, y) => page.touchscreen.tap(x, y),
  offset: { x: 0, y: 0 },
});

try {
  // -----------------------------------------------------------------------------------------------------------------
  // 0. o pacote portátil EXTRAÍDO fora do repositório, o servidor dele sem Node/Git no PATH
  // -----------------------------------------------------------------------------------------------------------------
  report.check(relative(REPO_ROOT, work).startsWith('..'), '0: a pasta do teste fica FORA do repositório', work);
  let zip = arg('--zip') ?? join(REPO_ROOT, 'local', 'dist', 'vnbobo-editor', 'VNbobo-portatil.zip');
  if (!existsSync(zip)) {
    const built = await buildPortable({ out: join(work, 'VNbobo-portatil.zip'), log: () => undefined });
    zip = built.zip;
    report.set('builtNow', { zipBytes: built.zipBytes, files: built.files, ms: Math.round(built.ms) });
  }
  const zipState = fileState(zip);
  report.set('zip', { path: relative(REPO_ROOT, zip), bytes: zipState.size, sha256: zipState.sha256 });
  const pc = join(work, 'pc');
  const t0 = performance.now();
  const extracted = unzipTo(zip, pc);
  const root = join(pc, 'VNbobo');
  report.check(
    existsSync(join(root, 'node', 'node.exe')) && existsSync(join(root, 'app', 'server.mjs')) && extracted > 100,
    `0: pacote extraído (${extracted} arquivos em ${Math.round(performance.now() - t0)} ms): VNbobo\\node\\node.exe + app\\server.mjs`,
  );
  // W15 (correção final da AC1, achado de privacidade "major"): os avisos de licença DENTRO do zip que o amigo recebe
  const noticeProblems = portableNoticeProblems((rel) => {
    const p = join(root, ...rel.split('/'));
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  });
  report.check(
    noticeProblems.length === 0 &&
      existsSync(join(root, 'app', 'node_modules', '@img', 'colour', 'LICENSE.md')) &&
      /LGPLv3/.test(readFileSync(join(root, 'app', 'node_modules', '@img', 'sharp-win32-x64', 'README.md'), 'utf8')) &&
      /LICENÇAS/.test(readFileSync(join(root, 'LEIA-ME.txt'), 'utf8')),
    '0: licenças no pacote: node\\LICENSE (o oficial do Node.js), app\\THIRD_PARTY.txt, app\\web\\THIRD_PARTY.txt, app\\player\\LICENSES.txt, app\\node_modules\\THIRD_PARTY.txt (libvips + LGPL-3.0 + GPL-3.0), o README da tabela da libvips, o LICENSE.md do @img/colour e a seção LICENÇAS no LEIA-ME',
    noticeProblems,
  );
  const sysRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) =>
        k.toUpperCase() !== 'PATH' &&
        !k.toUpperCase().startsWith('NODE') &&
        !k.toUpperCase().startsWith('GIT') &&
        !k.toUpperCase().startsWith('NPM') &&
        k.toUpperCase() !== 'VITEST',
    ),
  );
  env['PATH'] = `${sysRoot}\\System32;${sysRoot};${sysRoot}\\System32\\WindowsPowerShell\\v1.0`;
  env['VNBOBO_TEST'] = '1';
  const where = (exe: string): number | null =>
    spawnSync(`${sysRoot}\\System32\\where.exe`, [exe], { env, encoding: 'utf8' }).status;
  report.check(where('node') !== 0 && where('git') !== 0, '0: sem Node e sem Git no PATH do servidor do pacote');
  const projects = join(work, 'Documentos', 'VNbobo');
  mkdirSync(projects, { recursive: true });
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
  report.set('server', { base });

  // -----------------------------------------------------------------------------------------------------------------
  // 7a. guardas do servidor do pacote (antes de qualquer projeto: nada pode ser gravado por fora)
  // -----------------------------------------------------------------------------------------------------------------
  // as 6 rotas recolhidas pelo despachante (`dev/*-route.ts`: publicar, publicação com 1 clique, importar, prévia no
  // celular, scripts, atualização) e a criação de projeto da API do servidor
  const routePaths = [
    '/__vnbobo/deploy/commit',
    '/__vnbobo/deploy/plan',
    '/__vnbobo/deploy/connect',
    '/__vnbobo/publish/build',
    '/__vnbobo/import/start',
    '/__vnbobo/preview/session',
    '/__vnbobo/scripts/bundle',
    '/__vnbobo/update/apply',
  ];
  const probes = await probeGuards(base, routePaths);
  const apiProbes = (await probeGuards(base, ['/__vnbobo/api/projects'])).filter((p) => p.method === 'POST');
  const open = [...probes, ...apiProbes].filter((p) => p.status !== 403);
  report.set('guards', { probes: probes.length + apiProbes.length, notForbidden: open });
  report.check(
    open.length === 0,
    `7: escrita "de fora" (sem X-VNbobo-Editor / Origin de outro site / Sec-Fetch-Site cross-site) nas ${routePaths.length} ações das 6 rotas × 4 métodos + criar projeto = ${probes.length + apiProbes.length} pedidos, todos 403`,
    open.slice(0, 20),
  );
  const status = await fetch(new URL('/__vnbobo/update/status', base));
  report.check(status.status === 200, '7: GET /__vnbobo/update/status continua 200 (leitura não precisa da guarda)');
  await status.arrayBuffer();

  // -----------------------------------------------------------------------------------------------------------------
  // 1. Importar do PowerPoint (o .pptx sintético)
  // -----------------------------------------------------------------------------------------------------------------
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  closers.push(() => context.close());
  const external: string[] = [];
  await context.route(
    (u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && (u.protocol === 'http:' || u.protocol === 'https:'),
    (r) => {
      external.push(r.request().url());
      return r.abort();
    },
  );
  // o seletor nativo do Windows não é automatizável: o editor cai no <input type=file> (o mesmo caminho do Firefox)
  await context.addInitScript(() => {
    for (const k of ['showDirectoryPicker', 'showOpenFilePicker', 'showSaveFilePicker'])
      Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true });
  });
  const page = await context.newPage();
  const problems = watchProblems(page);
  await page.goto(base);
  await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
  await installCounter(page);
  const gen = generatePptx({ slides: 12, seed: 7, audioEvery: 5, audioBytes: 8 * 1024, imageSize: { w: 160, h: 120 } });
  const synth = join(work, 'Meu jogo novo.pptx');
  writeFileSync(synth, gen.bytes);
  const imp = await importPptx(page, synth, { title: 'Jogo do Amigo' });
  report.set('import', imp);
  const projectDir = join(projects, imp.id);
  report.check(
    imp.clicks <= 6 && existsSync(join(projectDir, 'project.json')),
    `1: Importar do PowerPoint (.pptx sintético, ${gen.slides} slides) em ${imp.clicks} cliques (${imp.labels.join(' → ')}), ${(imp.ms / 1000).toFixed(1)} s até o projeto aberto — na pasta de projetos do pacote`,
    imp,
  );
  const migrating = (JSON.parse(readFileSync(join(projectDir, 'editor.json'), 'utf8')) as { state?: string }).state;
  report.check(migrating === 'migrating', '1: projeto "em migração" (dá para reimportar)', migrating);
  await page.screenshot({ path: join(AC1_OUT, 'friend-1-imported.png') });
  // a gravação nos arquivos do projeto "de fora" também é recusada (e nada muda no disco)
  {
    const pjBefore = fileState(join(projectDir, 'project.json'));
    // o arquivo (PUT/DELETE/POST/PATCH) e o lote (`?op=commit|prepare`, só POST — outro método nem chega lá)
    const fsProbes = [
      ...(await probeGuards(base, [`/__vnbobo/local/${imp.id}/fs/project.json`])),
      ...(
        await probeGuards(base, [`/__vnbobo/local/${imp.id}/fs/?op=commit`, `/__vnbobo/local/${imp.id}/fs/?op=prepare`])
      ).filter((p) => p.method === 'POST'),
    ];
    const fsOpen = fsProbes.filter((p) => p.status !== 403);
    const pjAfter = fileState(join(projectDir, 'project.json'));
    report.check(
      fsOpen.length === 0 && pjAfter.sha256 === pjBefore.sha256 && pjAfter.mtimeMs === pjBefore.mtimeMs,
      `7: gravar nos arquivos do projeto "de fora" (${fsProbes.length} pedidos) = 403 e o project.json não muda`,
      fsOpen.slice(0, 10),
    );
  }

  // -----------------------------------------------------------------------------------------------------------------
  // 2. editar uma fala
  // -----------------------------------------------------------------------------------------------------------------
  const map = await followMap(page, null);
  report.set('chapter', { slides: map.order.length, withFollow: Object.keys(map.follow).length, ...map });
  const first = map.order[0];
  if (!first) throw new Error('o capítulo importado não tem slides');
  const target = await textTarget(page, first);
  if (!target) throw new Error('nenhuma caixa de texto no 1º slide');
  const edited = await editText(page, first, target, MARK);
  report.check(edited.endsWith(MARK), `2: fala do 1º slide editada pela interface (${target})`, edited.slice(-80));

  // -----------------------------------------------------------------------------------------------------------------
  // 3. Publicar ▾ › Arquivo .zip e › Pacote para o itch.io
  // -----------------------------------------------------------------------------------------------------------------
  const pz = await publishLocal(page, 'zip');
  report.set('publishZip', pz);
  report.check(
    pz.file.endsWith(`${imp.id}.zip`) && existsSync(pz.file) && pz.clicks <= 4,
    `3: Publicar ▾ › Arquivo .zip → "pronto ✓" em ${pz.clicks} cliques (${pz.labels.join(' → ')}; 1ª vez, com a escolha do destino); resumo ${(pz.toConfirmMs / 1000).toFixed(1)} s, envio ${(pz.sendMs / 1000).toFixed(1)} s`,
    pz,
  );
  const pi = await publishLocal(page, 'itch-zip');
  report.set('publishItch', pi);
  const itchFiles = existsSync(pi.file) ? zipEntries(pi.file) : [];
  report.check(
    pi.file.endsWith(`${imp.id}-itch.zip`) &&
      itchFiles.includes('index.html') &&
      itchFiles.length <= 1000 &&
      /itch\.io/i.test(pi.text) &&
      pi.guide,
    `3: Publicar ▾ › Pacote para o itch.io → "pronto ✓" com o passo a passo do itch, em ${pi.clicks} cliques, ${itchFiles.length} arquivos (index.html na raiz, ≤ 1.000)`,
    { file: pi.file, files: itchFiles.length, text: pi.text.slice(0, 300) },
  );
  // licenças e o que NÃO vai para o itch (F7_DESENHO §8): as licenças das fontes juntas, sem o kit nem os retidos
  const zipFiles = existsSync(pz.file) ? zipEntries(pz.file) : [];
  const kit = itchFiles.filter((f) =>
    /^(\.github\/|vercel\.json$|_headers$|\.nojekyll$|PUBLICAR\.md$|game\/retained\.json$)/.test(f),
  );
  report.set('packages', { zip: zipFiles.length, itch: itchFiles.length, itchKit: kit });
  report.check(
    itchFiles.includes('game/fonts/LICENSES.txt') &&
      kit.length === 0 &&
      zipFiles.some((f) => /^game\/fonts\/.+\.txt$/i.test(f)) &&
      !zipFiles.includes('game/retained.json'),
    '3: licenças das fontes livres nos dois pacotes (itch: game/fonts/LICENSES.txt); o do itch sem o kit (.github, vercel.json, _headers, .nojekyll, PUBLICAR.md) e nenhum dos dois com os retidos',
    { kit, itchHasLicenses: itchFiles.includes('game/fonts/LICENSES.txt') },
  );
  // W15 (correção final): o player do VNbobo e os componentes dele com a licença (MIT do VNbobo + fflate + Workbox)
  report.check(
    zipFiles.includes('LICENSES.txt') && itchFiles.includes('LICENSES.txt'),
    '3: LICENSES.txt do player (MIT do VNbobo, fflate, Workbox) na raiz do .zip e do pacote do itch',
    { zip: zipFiles.includes('LICENSES.txt'), itch: itchFiles.includes('LICENSES.txt') },
  );
  const savedText = readFileSync(join(projectDir, 'patches', 'editor.json'), 'utf8');
  report.check(
    savedText.includes(MARK.trim()),
    '3: a fala editada foi GRAVADA no projeto antes de gerar (patches/editor.json)',
  );
  report.check(
    problems.filter((p) => !OPTIONAL_404.test(p)).length === 0,
    '3: 0 erros de console/HTTP no editor do pacote',
    problems,
  );

  // -----------------------------------------------------------------------------------------------------------------
  // 4. o .zip servido por um servidor estático, jogado no Android emulado do começo ao fim
  // -----------------------------------------------------------------------------------------------------------------
  const { serveStatic } = await import('@vnbobo/cli/site');
  const zipSite = join(work, 'site-zip');
  const nZip = unzipTo(pz.file, zipSite);
  const s1 = await serveStatic(zipSite, { port: 0, host: '127.0.0.1' });
  closers.push(() => s1.close());
  {
    const ctx = await browser.newContext(ANDROID);
    closers.push(() => ctx.close());
    const p = await ctx.newPage();
    const probs = watchProblems(p);
    await p.goto(s1.url);
    const surface = pageSurface(p);
    await playerReady(surface);
    await enterGame(surface, 'Novo jogo');
    let firstText = '';
    const loop = map.onEnd === 'loop';
    const played = await playChapter(surface, (slide) => map.follow[slide] ?? null, {
      loop,
      onSlide: async (_slide, i) => {
        if (i === 0) {
          await p.waitForTimeout(700);
          firstText = await p.locator('.nv-slide').first().innerText();
          await p.screenshot({ path: join(AC1_OUT, 'friend-4-android-first.png') });
        }
      },
    });
    await p.screenshot({ path: join(AC1_OUT, 'friend-4-android-end.png') });
    const errs = await gameErrors(surface);
    report.set('playZip', { files: nZip, url: s1.url, ...played });
    report.check(
      firstText.includes(MARK.trim()),
      '4: no Android, o 1º slide mostra a fala editada',
      firstText.slice(0, 200),
    );
    const ended = loop ? played.wrappedTo === map.order[0] : played.endScreen === 'title';
    report.check(
      ended && played.slides.join(',') === map.order.join(','),
      `4: o .zip (${nZip} arquivos, servidor estático) jogado no Android 800 × 360 por TOQUES do começo ao fim: ${played.slides.length} slides na ordem do capítulo e, no último, o fim do capítulo (${loop ? '"repetir até Esc": volta ao 1º slide' : 'volta ao título'}) — ${(played.ms / 1000).toFixed(1)} s`,
      { seen: played.slides, want: map.order, end: played.endScreen, wrappedTo: played.wrappedTo, onEnd: map.onEnd },
    );
    report.check(errs.length === 0 && probs.length === 0, '4: 0 erro de console/HTTP/jogo no site do .zip', [
      ...errs,
      ...probs,
    ]);
    await ctx.close();
  }

  // -----------------------------------------------------------------------------------------------------------------
  // 5. o pacote do itch.io num iframe de OUTRA origem (sandbox do itch); saves voltam depois de recarregar
  // -----------------------------------------------------------------------------------------------------------------
  const itchSite = join(work, 'site-itch');
  const nItch = unzipTo(pi.file, itchSite);
  const s2 = await serveStatic(itchSite, { port: 0, host: '127.0.0.1' });
  closers.push(() => s2.close());
  const host = await itchHost(`${s2.url}index.html`);
  closers.push(() => host.close());
  {
    const ctx = await browser.newContext(ANDROID);
    closers.push(() => ctx.close());
    const p = await ctx.newPage();
    const probs = watchProblems(p);
    const gameFrame = async () => {
      await p.goto(host.url);
      const h = await p.waitForSelector('#game_drop');
      const f = await h.contentFrame();
      if (!f) throw new Error('sem o iframe do jogo');
      const surface: PlayerSurface = { frame: f, tap: (x, y) => p.touchscreen.tap(x, y), offset: { x: 0, y: 0 } };
      await playerReady(surface);
      return surface;
    };
    let surface = await gameFrame();
    const origins = await surface.frame.evaluate(() => ({ self: location.origin, top: document.referrer }));
    await enterGame(surface, 'Novo jogo');
    // 3 slides adiante por toques (o salvamento automático acompanha)
    let cur = await (async () => {
      const t = Date.now();
      let s: string | null = null;
      while (!(s = await slideOf(surface)) && Date.now() - t < 60_000) await p.waitForTimeout(100);
      return s;
    })();
    for (let i = 0; i < 3 && cur; i++) {
      const before = cur;
      const follow = map.follow[before];
      if (!follow || !(await tapObject(surface, follow))) throw new Error(`sem Seguir em ${before}`);
      const t = Date.now();
      while ((cur = await slideOf(surface)) === before && Date.now() - t < 20_000) await p.waitForTimeout(80);
    }
    const reached = cur;
    await p.waitForTimeout(1500);
    const errs1 = await gameErrors(surface);
    await p.screenshot({ path: join(AC1_OUT, 'friend-5-itch-before-reload.png') });
    // recarrega a PÁGINA do itch (o jogador fechou e voltou)
    surface = await gameFrame();
    await waitScreen(surface, 'tap');
    await tapSelector(surface, '[data-nv-action="tap-to-play"]');
    await waitScreen(surface, 'title');
    await p.waitForTimeout(400);
    const hasContinue = (await surface.frame.getByRole('button', { name: TITLE_BUTTON.Continuar }).count()) > 0;
    let resumed: string | null = null;
    if (hasContinue) {
      const b = await surface.frame.getByRole('button', { name: TITLE_BUTTON.Continuar }).first().boundingBox();
      if (b) await surface.tap(b.x + b.width / 2, b.y + b.height / 2);
      const t = Date.now();
      while (!(resumed = await slideOf(surface)) && Date.now() - t < 30_000) await p.waitForTimeout(100);
    }
    await p.screenshot({ path: join(AC1_OUT, 'friend-5-itch-after-reload.png') });
    const errs2 = await gameErrors(surface);
    report.set('itch', { files: nItch, host: host.url, game: s2.url, origins, reached, resumed, hasContinue });
    report.check(
      origins.self !== new URL(host.url).origin && /127\.0\.0\.1/.test(origins.self),
      `5: o pacote do itch.io (${nItch} arquivos) roda num iframe de OUTRA origem (${origins.self} dentro de ${new URL(host.url).origin}) com o sandbox do itch`,
      origins,
    );
    report.check(
      !!reached && hasContinue && resumed === reached,
      `5: saves voltam depois de recarregar a página: "Continuar" leva ao slide em que o jogo estava (${reached})`,
      { reached, resumed, hasContinue },
    );
    report.check(
      errs1.length === 0 && errs2.length === 0 && probs.length === 0,
      '5: 0 erro de console/HTTP/jogo no iframe do itch',
      [...errs1, ...errs2, ...probs],
    );
    await ctx.close();
  }

  // -----------------------------------------------------------------------------------------------------------------
  // 6. o original do JANTAR pelo caminho do catálogo (só leitura; skipIf)
  // -----------------------------------------------------------------------------------------------------------------
  const catalogPath = join(REPO_ROOT, 'local', 'games.json');
  const game = !NO_JANTAR && existsSync(catalogPath) ? loadCatalog(catalogPath)['jantar'] : undefined;
  const src = game?.sources[0];
  if (!game || !src || !existsSync(src.file))
    report.skip('6: JANTAR (original do catálogo)', NO_JANTAR ? '--no-jantar' : 'sem local/games.json ou o original');
  else {
    const before = fileState(src.file);
    await page.goto(base);
    await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
    await installCounter(page);
    const j = await importPptx(page, src.file, {
      title: game.title,
      chapter: { title: src.title ?? 'Capítulo 1', code: src.chapter },
    });
    report.set('jantarImport', { clicks: j.clicks, ms: j.ms, id: j.id, outcome: j.outcome });
    report.check(
      j.clicks <= 6 && existsSync(join(projects, j.id, 'project.json')),
      `6: JANTAR importado do ORIGINAL (caminho do catálogo, só leitura) em ${j.clicks} cliques, ${(j.ms / 1000).toFixed(1)} s`,
    );
    const jm = await followMap(page, null);
    let editedJ = false;
    for (const slide of jm.order.slice(0, 30)) {
      const t = await textTarget(page, slide);
      if (!t) continue;
      const txt = await editText(page, slide, t, MARK);
      editedJ = txt.endsWith(MARK);
      report.set('jantarEdited', { slide, object: t });
      break;
    }
    report.check(editedJ, '6: uma fala do JANTAR editada pela interface');
    const pj = await publishLocal(page, 'zip');
    report.set('jantarZip', { clicks: pj.clicks, toConfirmMs: pj.toConfirmMs, sendMs: pj.sendMs });
    report.check(
      pj.file.endsWith(`${j.id}.zip`) && existsSync(pj.file),
      `6: JANTAR › Arquivo .zip "pronto ✓" (resumo ${(pj.toConfirmMs / 1000).toFixed(1)} s, envio ${(pj.sendMs / 1000).toFixed(1)} s)`,
    );
    const jSite = join(work, 'site-jantar');
    const nJ = unzipTo(pj.file, jSite);
    const s3 = await serveStatic(jSite, { port: 0, host: '127.0.0.1' });
    closers.push(() => s3.close());
    const ctx = await browser.newContext(ANDROID);
    closers.push(() => ctx.close());
    const p = await ctx.newPage();
    const probs = watchProblems(p);
    await p.goto(s3.url);
    const surface = pageSurface(p);
    await playerReady(surface);
    await enterGame(surface, 'Novo jogo');
    let slide: string | null = null;
    const t = Date.now();
    while (!(slide = await slideOf(surface)) && Date.now() - t < 60_000) await p.waitForTimeout(100);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: join(AC1_OUT, 'friend-6-jantar-android.png') });
    const errs = await gameErrors(surface);
    report.check(
      !!slide && (await screenOf(surface)) === 'game' && errs.length === 0 && probs.length === 0,
      `6: o .zip do JANTAR (${nJ} arquivos) abre no Android 800 × 360 e começa o jogo por toques (1º slide ${slide}), 0 erro`,
      [...errs, ...probs],
    );
    await ctx.close();
    const after = fileState(src.file);
    report.check(
      after.sha256 === before.sha256 && after.mtimeMs === before.mtimeMs && after.size === before.size,
      '6: o original do JANTAR intacto (sha256 + data de modificação + tamanho antes = depois)',
    );
    report.check(
      problems.filter((x) => !OPTIONAL_404.test(x)).length === 0,
      '6: 0 erros de console/HTTP no editor do pacote (JANTAR)',
      problems,
    );
  }

  // -----------------------------------------------------------------------------------------------------------------
  // 7b. erros e pedidos para fora
  // -----------------------------------------------------------------------------------------------------------------
  report.check(external.length === 0, '7: nenhum pedido do editor para fora do PC', external);
  report.check(
    !/\b(Error|TypeError|ReferenceError)\b.*\n\s+at /.test(serverOut),
    '7: o servidor do pacote não registrou exceção',
    serverOut.slice(-2000),
  );
  report.set('serverTail', serverOut.slice(-1500));
} catch (e) {
  report.check(false, 'roteiro parou', `${(e as Error).stack ?? String(e)}\n--- servidor:\n${serverOut.slice(-3000)}`);
} finally {
  for (const c of closers.reverse()) await Promise.resolve(c()).catch(() => undefined);
  server?.kill();
  await browser.close().catch(() => undefined);
  await sleep(500);
  if (args.includes('--keep')) console.log(`(--keep) pasta do teste mantida: ${work}`);
  else rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
const out = report.write();
const c = report.counts;
console.log(
  `\n${report.ok ? 'VERDE' : 'VERMELHO'} — ${c.passed} ok, ${c.failed} falha(s), ${c.skipped} pulada(s) — ${out}`,
);
process.exit(report.ok ? 0 : 1);
